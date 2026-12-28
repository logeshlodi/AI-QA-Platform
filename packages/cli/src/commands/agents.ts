// Helpers for the aiqa agents commands: formatting triage verdicts, heal reviews and the agent log,
// and rerunning a test.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import type { AgentRunRecord, HealingReview, SpecCheck, TriageContext, TriageVerdict } from '@aiqa/ai-agents';
import { formatTraceSummary } from '@aiqa/ai-agents';
import { insideDir } from './paths';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** One block per failed test: label, why, the evidence and what to do next. */
export function formatTriage(items: { ctx: TriageContext; verdict: TriageVerdict }[], model: string): string {
  if (items.length === 0) return 'Nothing to triage: the run has no failed or flaky tests.';
  const blocks = items.map(({ ctx, verdict }) =>
    [
      `${verdict.label.toUpperCase().padEnd(12)} ${ctx.title}  (${verdict.source}, ${verdict.confidence} confidence)`,
      `  why:   ${verdict.reason}`,
      ...verdict.evidence.map((e) => `  seen:  ${clip(e, 140)}`),
      ...(ctx.trace ? formatTraceSummary(ctx.trace).map((l) => `  trace: ${clip(l, 160)}`) : []),
      `  next:  ${verdict.nextStep}`,
      `  id:    ${ctx.testId}`,
    ].join('\n'),
  );
  return [
    `Model: ${model}`,
    '',
    ...blocks,
    'Wrong label? Record the right one and triage answers from it next time:\n  pnpm aiqa agents feedback triage <id> <product|test|flaky|environment> --note "why"',
  ].join('\n\n');
}

/** The agent run log, newest first. */
export function formatAgentLog(records: AgentRunRecord[]): string {
  if (records.length === 0) return 'No agent runs logged yet. Try "pnpm aiqa agents triage".';
  const pad = (v: string | number, w: number) => String(v).padEnd(w);
  const head = `${pad('Started (UTC)', 18)}${pad('Agent', 9)}${pad('Source', 8)}${pad('Tools', 7)}${pad('Time', 9)}${pad('Model', 26)}${pad('Prompt', 22)}Result`;
  const rows = records.map((r) => {
    const out = r.output as { label?: string } | undefined;
    return `${pad(r.startedAt.replace('T', ' ').slice(0, 16), 18)}${pad(r.agent, 9)}${pad(r.source, 8)}${pad(r.toolCalls.length, 7)}${pad(`${(r.durationMs / 1000).toFixed(1)}s`, 9)}${pad(clip(r.model, 25), 26)}${pad(clip(r.prompt ?? '-', 21), 22)}${out?.label ?? ''}${r.fallbackReason && r.source === 'rules' && out?.label === 'unknown' ? ` (${clip(r.fallbackReason, 50)})` : ''}`;
  });
  return [head, ...rows].join('\n');
}

/** "Add the backpack to the cart" -> "add-the-backpack-to-the-cart" (at most 60 characters). */
export const slug = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/, '');

const tail = (text: string, lines: number) => text.split('\n').slice(-lines).join('\n');

/**
 * What to change, for a Playwright error that does not say it. The model gets this above the error:
 * on 24 Dec `qwen3:8b` read "toHaveText failed" on a dropdown and wrote the same line again.
 */
export function failureAdvice(output: string): string {
  if (/toHaveText\(\w*\) failed/.test(output) && /locator resolved to <select\b/.test(output))
    return (
      'How to fix it: toHaveText on a <select> reads the text of every option, not the chosen one. ' +
      "Check the chosen option by its value instead: await expect(locator).toHaveValue('<the option value>').\n"
    );
  const role = /Argument of type '"(\w+)"' is not assignable to parameter of type '"none"/.exec(output)?.[1];
  if (role)
    return (
      `How to fix it: "${role}" is an HTML tag, not a role a user perceives. ` +
      "Check the text instead: await expect(row).toContainText('…').\n"
    );
  if (/Property '\w+' does not exist on type 'Locator'/.test(output))
    return (
      'How to fix it: a Locator has no members of a page object. ' +
      "Check a text inside it: await expect(list.first()).toContainText('…').\n"
    );
  const [, missing, owner] = /Property '(\w+)' does not exist on type '(\w+)'/.exec(output) ?? [];
  if (missing)
    return (
      `How to fix it: ${owner} has no ${missing}, and you cannot add one. ` +
      "Find it by its text: await expect(page.getByText('…')).toBeVisible().\n"
    );
  return '';
}

/**
 * The generator's check: write the spec, lint it, then run it `runs` times in Chromium with no
 * retries. Lint and test output on failure go back to the model as its errors. With `runs` at 0 it
 * stops after the type-check: `aiqa automate --generate` checks a spec before any browser opens.
 */
export function specCheck(framework: string, file: string, runs: number): SpecCheck {
  const repoRoot = path.resolve(framework, '..', '..');
  const eslint = path.join(repoRoot, 'node_modules', 'eslint', 'bin', 'eslint.js');
  const playwright = require.resolve('@playwright/test/cli', { paths: [framework] });
  const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  return async (written, attempt) => {
    let code = written;
    // The name comes from a model or the command line: a plain relative path only, and never one that
    // could be read as an option by the tools it is passed to.
    if (!/^\w[\w./-]*$/.test(file)) throw new Error(`${file}: not a plain relative spec path`);
    const target = insideDir(framework, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
    console.log(
      runs > 0
        ? `  attempt ${attempt}: wrote ${file}; linting, type-checking and running it ${runs} times…`
        : `  attempt ${attempt}: wrote ${file}; linting and type-checking it…`,
    );
    const lint = spawnSync(process.execPath, [eslint, '--no-warn-ignored', '--fix', target], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    // What ESLint can repair is not worth a model's attempt; the rest goes back with its line.
    code = fs.readFileSync(target, 'utf8');
    if (lint.status !== 0) {
      // Show the model the lines ESLint points at, not only their numbers.
      const source = code.split('\n');
      const cited = [...(lint.stdout + lint.stderr).matchAll(/^\s+(\d+):\d+\s+error/gm)]
        .map((m) => Number(m[1]))
        .map((n) => `line ${n}: ${source[n - 1]?.trim() ?? ''}`);
      return { ok: false, errors: `ESLint:\n${tail(lint.stdout + lint.stderr, 40)}\n${cited.join('\n')}` };
    }
    // Type-check before running: a page-object member the model made up ("Property 'sortCombobox'
    // does not exist on type 'InventoryPage'") is a clear error here, and only a TypeError at run time.
    const types = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json', '--noEmit', '--pretty', 'false'], {
      cwd: framework,
      encoding: 'utf8',
    });
    const ours = (types.stdout + types.stderr)
      .split('\n')
      .filter((line) => line.replaceAll('\\', '/').includes(file));
    if (ours.length > 0) {
      const source = code.split('\n');
      const cited = ours
        .map((l) => /\((\d+),\d+\)/.exec(l)?.[1])
        .filter(Boolean)
        .map((n) => `line ${n}: ${source[Number(n) - 1]?.trim() ?? ''}`);
      return {
        ok: false,
        errors: `${failureAdvice(ours.join('\n'))}TypeScript:\n${ours.slice(0, 20).join('\n')}\n${cited.join('\n')}`,
      };
    }
    if (runs === 0) return { ok: true, code };
    const run = spawnSync(
      process.execPath,
      [
        playwright,
        'test',
        file,
        '--project=chromium',
        `--repeat-each=${runs}`,
        '--retries=0',
        '--reporter=line',
      ],
      { cwd: framework, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' }, timeout: 600_000 },
    );
    if (run.status !== 0) {
      const output = run.stdout + run.stderr;
      return { ok: false, errors: `${failureAdvice(output)}Playwright:\n${tail(output, 60)}` };
    }
    return { ok: true, code };
  };
}

/** Asks on the terminal; with no terminal (CI, a pipe) the answer is always no. */
export async function askOnTerminal(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}

export function formatHealingReviews(reviews: HealingReview[]): string {
  if (reviews.length === 0)
    return 'No heal events recorded yet. Runs that heal a locator (UI or mobile) record them.';
  return reviews
    .map((r) =>
      r.status === 'refused'
        ? `REFUSED  ${r.locatorKey}\n  ${r.reason}`
        : [
            `${r.status.toUpperCase().padEnd(8)} ${r.locatorKey}  (${r.source})`,
            '',
            `  ${r.title}`,
            '',
            ...(r.body ?? '').split('\n').map((l) => `  ${l}`),
            '',
            r.diff,
          ].join('\n'),
    )
    .join('\n\n');
}

const SUITE_PACKAGES: Record<string, string> = {
  ui: 'playwright-framework',
  api: 'api-framework',
  data: 'data-framework',
  mobile: 'mobile-framework',
};

/**
 * Reruns one test `times` times with no retries, in the package its suite belongs to, and counts the
 * results from Playwright's JSON report. Read-only: it writes only Playwright's own test-results.
 */
export function rerunTest(
  packagesDir: string,
  suite: string,
  title: string,
  times: number,
): { passed: number; failed: number } {
  const pkg = path.join(packagesDir, SUITE_PACKAGES[suite] ?? SUITE_PACKAGES.ui!);
  const playwright = require.resolve('@playwright/test/cli', { paths: [pkg] });
  const leaf = title.split(' › ').at(-1) ?? title;
  const grep = leaf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Mobile reruns go to the emulator projects only (not the fake driver's), one at a time.
  const project =
    suite === 'ui'
      ? ['--project=chromium']
      : suite === 'mobile'
        ? ['--project=android', '--project=android-apidemos']
        : [];
  const run = spawnSync(
    process.execPath,
    [
      playwright,
      'test',
      '--grep',
      grep,
      ...project,
      `--repeat-each=${times}`,
      '--retries=0',
      '--reporter=json',
    ],
    {
      cwd: pkg,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );
  try {
    const stats = (
      JSON.parse(run.stdout) as { stats: { expected: number; unexpected: number; flaky: number } }
    ).stats;
    return { passed: stats.expected + stats.flaky, failed: stats.unexpected };
  } catch {
    return { passed: 0, failed: times };
  }
}
