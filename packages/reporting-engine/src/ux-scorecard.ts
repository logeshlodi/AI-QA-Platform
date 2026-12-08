import fs from 'node:fs';
import path from 'node:path';
import type { AllureResult, AllureStep } from './allure';

/**
 * The UX scorecard: every `ux` test's findings (its `ux-findings` attachment, written by @aiqa/ux)
 * folded into one table per surface (the web app, the demo sites), one row per area. A check that ran
 * on a page passes when it found nothing, is "known" when it found only reviewed findings, and fails
 * on anything new. The score is the share of checks that passed outright.
 */

export const UX_AREAS: { area: string; matches: (check: string) => boolean }[] = [
  { area: 'Responsive', matches: (c) => c.startsWith('responsive-') },
  { area: 'Themes and motion', matches: (c) => c.startsWith('contrast-') || c === 'reduced-motion' },
  { area: 'Keyboard', matches: (c) => c === 'keyboard' || c === 'escape' },
  { area: 'Zoom and spacing', matches: (c) => ['reflow', 'zoom-200', 'text-spacing'].includes(c) },
  { area: 'Translation', matches: (c) => c === 'pseudo-locale' || c === 'rtl' },
  { area: 'Budgets', matches: (c) => c === 'budgets' },
];

export interface UxFindingsAttachment {
  ran: string[];
  findings: { check: string; key: string; rule: string; target: string; detail: string }[];
  new: string[];
  known: string[];
}

export interface UxAreaScore {
  area: string;
  checks: number;
  passed: number;
  known: number;
  failed: number;
}

export interface UxSurface {
  surface: string;
  score: number;
  areas: UxAreaScore[];
  newFindings: string[];
}

export interface UxScorecard {
  generatedAt: string;
  score: number;
  surfaces: UxSurface[];
}

const areaOf = (check: string) => UX_AREAS.find((a) => a.matches(check))?.area ?? 'Other';
const pct = (passed: number, checks: number) => (checks ? Math.round((passed / checks) * 100) : 100);

/**
 * Every `ux-findings` attachment of a result, wherever it sits. allure-playwright files an attachment
 * made with testInfo.attach under a step of its own name, not on the result itself (8 Dec: the
 * scorecard found none in CI, so it was never published).
 */
function findingsAttachments(step: AllureStep): { source: string }[] {
  return [
    ...(step.attachments ?? []).filter((a) => a.name === 'ux-findings'),
    ...(step.steps ?? []).flatMap(findingsAttachments),
  ];
}

/** Builds the scorecard from test results and a reader for their attachments (by Allure source name). */
export function uxScorecard(
  results: AllureResult[],
  readAttachment: (source: string) => string | undefined,
  now = new Date(),
): UxScorecard {
  const bySurface = new Map<string, { areas: Map<string, UxAreaScore>; newFindings: Set<string> }>();
  for (const result of results) {
    for (const attachment of findingsAttachments(result)) {
      const raw = readAttachment(attachment.source);
      if (!raw) continue;
      const data = JSON.parse(raw) as UxFindingsAttachment;
      const surface = result.labels?.find((l) => l.name === 'parentSuite')?.value ?? 'UX';
      const entry = bySurface.get(surface) ?? { areas: new Map(), newFindings: new Set<string>() };
      bySurface.set(surface, entry);
      for (const check of data.ran) {
        const area = areaOf(check);
        const score = entry.areas.get(area) ?? { area, checks: 0, passed: 0, known: 0, failed: 0 };
        entry.areas.set(area, score);
        const found = data.findings.filter((f) => f.check === check);
        score.checks += 1;
        if (!found.length) score.passed += 1;
        else if (found.some((f) => data.new.includes(f.key))) score.failed += 1;
        else score.known += 1;
        for (const f of found)
          if (data.new.includes(f.key)) entry.newFindings.add(`${f.rule} ${f.target}: ${f.detail}`);
      }
    }
  }
  const surfaces = [...bySurface.entries()]
    .map(([surface, e]) => {
      const areas = UX_AREAS.map((a) => e.areas.get(a.area)).filter((a): a is UxAreaScore => !!a);
      const checks = areas.reduce((n, a) => n + a.checks, 0);
      const passed = areas.reduce((n, a) => n + a.passed, 0);
      return {
        surface,
        score: pct(passed, checks),
        areas,
        newFindings: [...e.newFindings].sort((x, y) => x.localeCompare(y)),
      };
    })
    .sort((a, b) => a.surface.localeCompare(b.surface));
  const checks = surfaces.flatMap((s) => s.areas).reduce((n, a) => n + a.checks, 0);
  const passed = surfaces.flatMap((s) => s.areas).reduce((n, a) => n + a.passed, 0);
  return { generatedAt: now.toISOString(), score: pct(passed, checks), surfaces };
}

const esc = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** The scorecard as a small HTML page: the Allure attachment and the report hub use it. */
export function uxScorecardHtml(card: UxScorecard): string {
  const surfaces = card.surfaces
    .map(
      (s) => `<section><h2>${esc(s.surface)}: ${s.score}%</h2>
<table><caption>${esc(s.surface)}, UX checks by area</caption>
<thead><tr><th scope="col">Area</th><th scope="col">Checks</th><th scope="col">Passed</th><th scope="col">Known</th><th scope="col">Failed</th></tr></thead>
<tbody>${s.areas
        .map(
          (a) =>
            `<tr><th scope="row">${esc(a.area)}</th><td>${a.checks}</td><td>${a.passed}</td><td>${a.known}</td><td>${a.failed}</td></tr>`,
        )
        .join('')}</tbody></table>
${s.newFindings.length ? `<h3>New findings</h3><ul>${s.newFindings.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}</section>`,
    )
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>UX scorecard</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;max-width:860px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}td{font-variant-numeric:tabular-nums}caption{text-align:left;font-weight:600;padding:4px 0}</style>
</head><body><h1>UX scorecard: ${card.score}%</h1><p>Checks that passed outright, ${esc(card.generatedAt.slice(0, 16).replace('T', ' '))} UTC. Known findings are reviewed and accepted for now; failed ones are new.</p>
${surfaces}</body></html>`;
}

/** Reads the scorecard file a run wrote, or undefined when there is none yet. */
export function readUxScorecard(file: string): UxScorecard | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as UxScorecard;
  } catch {
    return undefined;
  }
}

/** Builds the scorecard from a folder of Allure results and writes it as JSON; returns it. */
export function writeUxScorecard(
  resultsDir: string,
  results: AllureResult[],
  file: string,
): UxScorecard | undefined {
  const card = uxScorecard(results, (source) => {
    const f = path.join(resultsDir, source);
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : undefined;
  });
  if (!card.surfaces.length) return undefined;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(card, null, 2) + '\n');
  return card;
}
