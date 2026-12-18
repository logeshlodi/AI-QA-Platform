// `aiqa orchestrate`: one story from requirement to release note in a single run (Phase 11, Sprint
// A3). bin.ts wires the real model, runner and heal store in; this file holds the parts that can be
// tested without them: the spec generator for the generate step, the heal proposer for the heal step,
// and the text a person reads at the end.
import fs from 'node:fs';
import path from 'node:path';
import {
  type ConditionsPlan,
  type GeneratedSpecs,
  generateSpec,
  type HealingReview,
  type ModelChoice,
  type Retriever,
  type RunLog,
  type RunTriage,
  type SpecCheck,
  summarizeStep,
  type WorkflowState,
} from '@aiqa/ai-agents';
import type { HealEvent } from '@aiqa/self-healing-engine';

/** A file name from a scenario's title: lower case, words joined by hyphens, at most 50 characters. */
export function specSlug(title: string): string {
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9]/)
    .filter(Boolean)
    .join('-')
    .slice(0, 50);
  return (words.endsWith('-') ? words.slice(0, -1) : words) || 'scenario';
}

export interface SpecGeneratorOptions {
  /** The Playwright package the specs go in, absolute. */
  framework: string;
  /** The repository root, so the spec paths handed on are repository-relative (the runner wants that). */
  root: string;
  url: string;
  /** The project's own files shown to the model as examples, relative to the framework. */
  examples: string[];
  /** Builds the check a spec must pass: lint clean and N runs in a row. */
  check: (file: string) => SpecCheck;
  model: ModelChoice;
  log?: RunLog;
  timeoutMs?: number;
  retriever?: Retriever;
  /** Where a spec that failed its checks is kept for review, outside the test folders. */
  rejectedDir: string;
  /** For tests: the generator itself. */
  generate?: typeof generateSpec;
}

/**
 * The generate step's writer: one spec per planned scenario, each kept only when it passes its
 * checks. A spec that fails is moved out of the suite to the rejected folder, as `agents generate`
 * does, so a failing generated test never stays in the tests folder.
 */
export function specGenerator(o: SpecGeneratorOptions): (plan: ConditionsPlan) => Promise<GeneratedSpecs> {
  return async (plan) => {
    if (!o.model.model) return { specs: [], rejected: [], reason: 'no model is set, so no spec was written' };
    const examples = o.examples.map((p) => ({
      path: p,
      code: fs.readFileSync(path.join(o.framework, p), 'utf8'),
    }));
    const out: GeneratedSpecs = { specs: [], rejected: [] };
    const generate = o.generate ?? generateSpec;
    for (const [i, scenario] of plan.plan.scenarios.entries()) {
      const conditionIds = plan.coverage.filter((c) => c.scenarios.includes(i)).map((c) => c.conditionId);
      if (!conditionIds.length) continue;
      const file = `tests/generated/${specSlug(scenario.title)}.spec.ts`;
      const result = await generate({ scenario, file, examples, url: o.url }, o.check(file), {
        model: o.model,
        ...(o.log ? { log: o.log } : {}),
        ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
        ...(o.retriever ? { retriever: o.retriever } : {}),
      });
      const written = path.join(o.framework, file);
      if (result.status === 'passed') {
        out.specs.push({
          path: path.relative(o.root, written).split(path.sep).join('/'),
          tests: [{ title: scenario.title.slice(0, 120), conditionIds }],
        });
        continue;
      }
      if (result.code) {
        fs.mkdirSync(o.rejectedDir, { recursive: true });
        fs.writeFileSync(path.join(o.rejectedDir, path.basename(file)), result.code);
      }
      fs.rmSync(written, { force: true });
      out.rejected.push({
        scenario: scenario.title,
        errors: (result.errors ?? result.status).split('\n').filter(Boolean).slice(0, 5),
      });
    }
    return out;
  };
}

/**
 * The heal step's proposer: the heals the run's own tests recorded (since it started), reviewed as
 * proposals only. Writing a fix stays with `aiqa agents heal-review --apply` and a person's yes.
 */
export function healProposer(o: {
  since: string;
  events: () => HealEvent[];
  review: (events: HealEvent[]) => Promise<HealingReview[]>;
}): (failures: RunTriage[]) => Promise<HealingReview[]> {
  return async (failures) => {
    if (!failures.length) return [];
    const fresh = o.events().filter((e) => e.createdAt >= o.since);
    return fresh.length ? o.review(fresh) : [];
  };
}

/**
 * Parses `--approve generate execute bug`: the risky steps a person agrees to before the run starts.
 * The bug step is risky only when the run files reports in a tracker (`--file-bugs ... --send`).
 */
export function preApproved(kinds: readonly string[] | undefined): Set<string> {
  const allowed = new Set(['generate', 'execute', 'bug']);
  const out = new Set<string>();
  for (const k of kinds ?? []) {
    if (!allowed.has(k)) throw new Error(`--approve takes generate, execute and bug only, not "${k}".`);
    out.add(k);
  }
  return out;
}

/** One line per step with what it found, then where the run's files are and how it ended. */
export function formatOrchestration(state: WorkflowState, folder: string, page?: string): string {
  const lines = [`Run ${state.id}: ${state.goal}`, ''];
  for (const step of state.plan.steps) {
    const last = state.results.filter((r) => r.stepId === step.id).at(-1);
    lines.push(
      `  ${(last?.status ?? 'not run').padEnd(7)} ${step.id.padEnd(11)} ${last ? summarizeStep(last) : ''}`.trimEnd(),
    );
  }
  lines.push('', `Status: ${state.status}${state.reason ? ` (${state.reason})` : ''}`);
  lines.push(`Files: ${folder} (requirement.md, plan.md, report.md, release-note.md, steps.jsonl)`);
  if (page) lines.push(`Run page: ${page}`);
  if (state.status === 'running') lines.push(`Carry on with: pnpm aiqa orchestrate --resume ${state.id}`);
  if (state.status === 'denied')
    lines.push(
      'A risky step was declined. Start again with --approve and the steps to agree to (generate, execute, bug).',
    );
  return lines.join('\n');
}
