import { z } from 'zod';

/**
 * A static security scan of the app file (OWASP MASVS) with MobSF, the open-source Mobile Security
 * Framework, run locally in Docker: nothing leaves the machine. `pnpm mobile masvs` starts MobSF,
 * uploads the pinned APK, scans it, and compares the high-severity findings with a baseline.
 *
 * The apps under test are third-party demo builds: their findings are known and not ours to fix, so
 * the baseline (masvs-baseline.json) lists them by title. The scan fails only on a high finding the
 * baseline does not know, which is what a team would gate a release on. A finding that disappears is
 * reported, so the baseline can be trimmed.
 */

/** One finding on MobSF's scorecard (`POST /api/v1/scorecard`). */
const Finding = z.object({
  title: z.string(),
  description: z.string().optional().default(''),
  section: z.string().optional().default(''),
});
export type Finding = z.infer<typeof Finding>;

const Scorecard = z.object({
  security_score: z.number().optional(),
  high: z.array(Finding).default([]),
  warning: z.array(Finding).default([]),
  info: z.array(Finding).default([]),
  secure: z.array(Finding).default([]),
  hotspot: z.array(Finding).default([]),
});
export type Scorecard = z.infer<typeof Scorecard>;

export function parseScorecard(body: unknown): Scorecard {
  const parsed = Scorecard.safeParse(body);
  if (!parsed.success)
    throw new Error(`MobSF scorecard did not have the expected shape: ${parsed.error.message.slice(0, 300)}`);
  return parsed.data;
}

const Baseline = z.object({
  app: z.string(),
  version: z.string(),
  /** Titles of the high findings already known for this build. */
  high: z.array(z.string()),
});
export type Baseline = z.infer<typeof Baseline>;

export function parseBaseline(body: unknown): Baseline {
  return Baseline.parse(body);
}

export interface BaselineComparison {
  /** High findings the baseline does not know: these fail the scan. */
  added: string[];
  /** Baseline entries the scan no longer reports: trim them. */
  gone: string[];
  known: string[];
}

/** Compares by title, ignoring case and spacing, so a reworded description does not count as new. */
export function compareWithBaseline(high: Finding[], baseline: Baseline): BaselineComparison {
  const key = (title: string) => title.toLowerCase().replace(/\s+/g, ' ').trim();
  const known = new Set(baseline.high.map(key));
  const found = new Set(high.map((f) => key(f.title)));
  const titles = [...new Set(high.map((f) => f.title))];
  return {
    added: titles.filter((t) => !known.has(key(t))),
    gone: baseline.high.filter((t) => !found.has(key(t))),
    known: titles.filter((t) => known.has(key(t))),
  };
}

/**
 * How many code findings fall under each MASVS group (STORAGE, CRYPTO, NETWORK, ...). MobSF tags its
 * code rules with a `masvs` id in the full report; the summary groups them by the part after the
 * standard's prefix, and leaves out rules without one.
 */
export function masvsGroups(report: unknown): Record<string, number> {
  const groups: Record<string, number> = {};
  const findings = (report as { code_analysis?: { findings?: Record<string, unknown> } } | undefined)
    ?.code_analysis?.findings;
  for (const finding of Object.values(findings ?? {})) {
    const id = (finding as { metadata?: { masvs?: unknown } } | undefined)?.metadata?.masvs;
    if (typeof id !== 'string') continue;
    const group = /^(?:MASVS|MSTG)-([A-Z]+)/i.exec(id)?.[1]?.toUpperCase();
    if (group) groups[group] = (groups[group] ?? 0) + 1;
  }
  return groups;
}

/** A short text summary for the console and the CI log. */
export function formatScan(
  card: Scorecard,
  comparison: BaselineComparison,
  groups: Record<string, number>,
): string {
  const lines = [
    `security score: ${card.security_score ?? 'n/a'} / 100`,
    `findings: ${card.high.length} high, ${card.warning.length} warning, ${card.info.length} info, ${card.secure.length} secure`,
    `MASVS groups in code: ${
      Object.entries(groups)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([g, n]) => `${g} ${n}`)
        .join(', ') || 'none tagged'
    }`,
  ];
  for (const t of comparison.added) lines.push(`NEW high: ${t}`);
  for (const t of comparison.gone) lines.push(`gone (trim the baseline): ${t}`);
  lines.push(
    comparison.added.length
      ? `FAIL: ${comparison.added.length} high finding(s) not in the baseline`
      : `ok: no high finding beyond the ${comparison.known.length} known`,
  );
  return lines.join('\n');
}

/** MobSF's REST API on this machine: upload, scan, then the scorecard and the full report. */
export async function scanWithMobsf(
  baseUrl: string,
  apiKey: string,
  file: { name: string; bytes: Uint8Array },
  fetchImpl: typeof fetch = fetch,
): Promise<{ scorecard: Scorecard; report: unknown }> {
  const call = async (path: string, body: FormData | URLSearchParams): Promise<unknown> => {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { Authorization: apiKey },
      body,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`MobSF ${path} → ${response.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as unknown;
  };
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file.bytes)]), file.name);
  const uploaded = z.object({ hash: z.string() }).parse(await call('/api/v1/upload', form));
  const hash = new URLSearchParams({ hash: uploaded.hash });
  await call('/api/v1/scan', hash);
  const scorecard = parseScorecard(await call('/api/v1/scorecard', hash));
  const report = await call('/api/v1/report_json', hash);
  return { scorecard, report };
}
