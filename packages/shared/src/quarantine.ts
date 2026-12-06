import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Flaky quarantine: tests that cannot be trusted right now are taken out of the gate, not deleted.
 * They are listed in quarantine.json at the repository root (by the flaky hunter, `aiqa agents flaky
 * --quarantine`, or by hand with `aiqa quarantine add`), and a test can also be tagged `@quarantine`.
 *
 * - Normal runs leave them out (AIQA_QUARANTINE unset or "exclude"), so a known flaky test cannot
 *   turn a build red or hide a real failure behind a retry.
 * - The quarantine job runs only them (AIQA_QUARANTINE=only), never blocking the build, and records
 *   its runs as their own suite ("ui-quarantine").
 * - `aiqa quarantine review` releases a test once it has passed `releaseAfter` (10) runs in a row
 *   there.
 */
export const QuarantinedTest = z.object({
  /** The test's title as written in test('…'), without tags or describe blocks. */
  title: z.string().min(1),
  /** Spec file, repository-relative; for people, the match is by title. */
  file: z.string().optional(),
  /** Which suite's runs to read when deciding to release it. */
  suite: z.string().default('ui'),
  reason: z.string().min(1),
  /** Who put it here: "flaky-hunter" or a person. */
  addedBy: z.string().min(1),
  /** ISO time it was quarantined; only runs after this count towards release. */
  since: z.string().datetime(),
  /** Green quarantine runs in a row needed to release it. */
  releaseAfter: z.number().int().min(1).default(10),
});
export type QuarantinedTest = z.infer<typeof QuarantinedTest>;

export const QuarantineFile = z.object({ tests: z.array(QuarantinedTest) });

/** quarantine.json at the repository root, or AIQA_QUARANTINE_FILE. */
export function quarantineFile(env: NodeJS.ProcessEnv = process.env): string {
  if (env.AIQA_QUARANTINE_FILE) return env.AIQA_QUARANTINE_FILE;
  let dir = process.cwd();
  for (;;) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return path.join(dir, 'quarantine.json');
    const up = path.dirname(dir);
    if (up === dir) return path.join(process.cwd(), 'quarantine.json');
    dir = up;
  }
}

/** The quarantined tests; none when the file does not exist. A file that does not parse is an error. */
export function readQuarantine(file = quarantineFile()): QuarantinedTest[] {
  if (!fs.existsSync(file)) return [];
  return QuarantineFile.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).tests;
}

export function writeQuarantine(tests: QuarantinedTest[], file = quarantineFile()): void {
  const sorted = [...tests].sort((a, b) => a.suite.localeCompare(b.suite) || a.title.localeCompare(b.title));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ tests: sorted }, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches the quarantined tests of a suite, and anything tagged @quarantine. */
export function quarantinePattern(tests: QuarantinedTest[], suite: string): RegExp {
  const titles = tests.filter((t) => t.suite === suite).map((t) => escape(t.title));
  return new RegExp(['@quarantine', ...titles].join('|'));
}

export type QuarantineMode = 'exclude' | 'only' | 'include';

export function quarantineMode(env: NodeJS.ProcessEnv = process.env): QuarantineMode {
  const mode = env.AIQA_QUARANTINE ?? 'exclude';
  if (mode === 'exclude' || mode === 'only' || mode === 'include') return mode;
  throw new Error(`AIQA_QUARANTINE must be exclude, only or include, not "${mode}"`);
}

/**
 * The grep options a Playwright project spreads into itself: leave the quarantined tests out (the
 * default), run only them, or run everything (AIQA_QUARANTINE=include, for a local check).
 */
export function playwrightQuarantine(
  suite: string,
  options: { env?: NodeJS.ProcessEnv; file?: string } = {},
): { grep?: RegExp; grepInvert?: RegExp } {
  const mode = quarantineMode(options.env);
  if (mode === 'include') return {};
  const pattern = quarantinePattern(readQuarantine(options.file ?? quarantineFile(options.env)), suite);
  return mode === 'only' ? { grep: pattern } : { grepInvert: pattern };
}
