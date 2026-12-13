// Evals for the assistant kit (ai-kit/): every skill and every prompt has a fixture with planted issues
// and the findings it must produce. `aiqa agents eval kit` runs them:
//   --check   offline: each eval's golden answer fits the schema and passes its own expectations (CI)
//   default   asks the configured model to do the work from the skill's or prompt's own text, and scores
//             what it answers against the same expectations; --record keeps the scores with the version
//             of each skill and prompt, so a change to a skill shows up as a change in its score.
// Loading and scoring live in scripts/ai-kit/skill-output.mjs, shared with validate.mjs and each skill's
// scripts/check-output.mjs, so a skill is judged the same way everywhere.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { askModel, type AgentCallOptions } from './agent-call';

export interface KitScore {
  found: string[];
  missed: string[];
  falseAlarms: string[];
  recall: number;
  gate: number;
  passed: boolean;
}

export interface KitEval {
  kind: 'skill' | 'prompt';
  name: string;
  version?: string;
  dir: string;
  instructions: string;
  /** The skill's references/*.md, joined: background SKILL.md relies on. */
  references?: string;
  schema?: Record<string, unknown>;
  fixture?: string;
  expected?: {
    mustFind: { id: string; pattern: string; why: string }[];
    mustNotFind?: unknown[];
    gate?: number;
  };
  sample?: string;
}

interface SkillOutputModule {
  listKitEvals(root: string): KitEval[];
  checkKitEvals(
    root: string,
    only?: string,
  ): { kind: 'skill' | 'prompt'; name: string; version?: string; problems: string[]; score?: KitScore }[];
  checkSchema(schema: unknown, value: unknown): string[];
  scoreOutput(expected: unknown, output: unknown): KitScore;
}

export interface KitEvalResult {
  kind: 'skill' | 'prompt';
  name: string;
  version: string;
  /** Problems with the eval itself (check mode) or with the answer's shape (model mode). */
  problems: string[];
  score?: KitScore;
  /** Why there is no score: no model, the model failed, no fixture. */
  reason?: string;
  passed: boolean;
}

/** The repository root: two levels above packages/ai-agents. */
export const KIT_ROOT = path.resolve(__dirname, '..', '..', '..');

export async function loadSkillOutput(root = KIT_ROOT): Promise<SkillOutputModule> {
  const file = path.join(root, 'scripts', 'ai-kit', 'skill-output.mjs');
  return (await import(pathToFileURL(file).href)) as SkillOutputModule;
}

/** The offline check: golden answers against schemas and expectations. No model needed. */
export async function checkKit(options: { root?: string; only?: string } = {}): Promise<KitEvalResult[]> {
  const mod = await loadSkillOutput(options.root);
  return mod.checkKitEvals(options.root ?? KIT_ROOT, options.only).map((r) => ({
    kind: r.kind,
    name: r.name,
    version: r.version ?? 'unversioned',
    problems: r.problems,
    score: r.score,
    passed: r.problems.length === 0,
  }));
}

const anyObject = z.record(z.string(), z.unknown());
const markdownAnswer = z.object({ answer: z.string().describe('the full answer, in Markdown') });

/** What the model is told: the skill's or prompt's own text, the schema to answer in, and the input. */
export function kitEvalPrompt(e: KitEval): { system: string; prompt: string } {
  const system =
    e.kind === 'skill'
      ? `You are running the "${e.name}" skill. Follow its instructions exactly.\n\n${e.instructions}\n\n` +
        (e.references ? `The skill's reference files:\n\n${e.references}\n\n` : '') +
        'Use the rule, category and record names these files define. ' +
        `Answer with one JSON object matching this JSON schema:\n${JSON.stringify(e.schema)}`
      : `You are answering the "${e.name}" prompt. Follow its instructions exactly.\n\n${e.instructions}\n\n` +
        'You cannot run commands or read other files: work from the input given. Put the whole answer, in ' +
        'Markdown, in the "answer" field of a JSON object.';
  return { system, prompt: `Input:\n\n${e.fixture ?? ''}` };
}

/** Runs each eval with the configured model and scores the answer. Never throws for one bad eval. */
export async function runKitEvals(
  options: AgentCallOptions & { root?: string; only?: string },
): Promise<KitEvalResult[]> {
  const mod = await loadSkillOutput(options.root);
  const results: KitEvalResult[] = [];
  for (const e of mod.listKitEvals(options.root ?? KIT_ROOT)) {
    if (options.only && e.name !== options.only) continue;
    const base = { kind: e.kind, name: e.name, version: e.version ?? 'unversioned' };
    if (!e.fixture || !e.expected) {
      results.push({ ...base, problems: [], reason: 'no eval', passed: false });
      continue;
    }
    const { system, prompt } = kitEvalPrompt(e);
    // A kit eval sends the skill's or prompt's own text, so its version is the kit's, not the library's.
    const kitRef = `kit:${e.name}@${e.version ?? 'unversioned'}`;
    const answer =
      e.kind === 'skill'
        ? await askModel(
            'kit-eval',
            { system, prompt, output: anyObject, logInput: { eval: e.name }, promptRef: kitRef },
            options,
          )
        : await askModel(
            'kit-eval',
            { system, prompt, output: markdownAnswer, logInput: { eval: e.name }, promptRef: kitRef },
            options,
          );
    if (!answer.output) {
      results.push({ ...base, problems: [], reason: answer.reason, passed: false });
      continue;
    }
    const output = e.kind === 'skill' ? answer.output : (answer.output as { answer: string }).answer;
    const problems = e.kind === 'skill' && e.schema ? mod.checkSchema(e.schema, output) : [];
    const score = mod.scoreOutput(e.expected, output);
    // A wrong shape is reported, but the findings are what the eval measures.
    results.push({ ...base, problems, score, passed: score.passed });
  }
  return results;
}

/**
 * Whether a model run is good enough to pass the build. Each eval has its own gate; a small local
 * model misses some, which is what the nightly measures, so the build fails only when the share of
 * evals passed drops below `minPassPct` (default 100: every eval must pass).
 */
export function kitEvalPassed(results: KitEvalResult[], minPassPct = 100): boolean {
  if (!results.length) return false;
  return (results.filter((r) => r.passed).length / results.length) * 100 >= minPassPct;
}

export function formatKitEval(results: KitEvalResult[], mode: 'check' | 'model'): string {
  const lines = results.map((r) => {
    const id = `${r.kind} ${r.name}@${r.version}`;
    const score = r.score
      ? `${r.score.found.length}/${r.score.found.length + r.score.missed.length} found${r.score.missed.length ? ` (missed ${r.score.missed.join(', ')})` : ''}${r.score.falseAlarms.length ? `, false alarms ${r.score.falseAlarms.join(', ')}` : ''}`
      : (r.reason ?? '');
    const problems = r.problems.length ? `\n      ${r.problems.join('\n      ')}` : '';
    return `  ${r.passed ? 'ok  ' : 'FAIL'} ${id}: ${score}${problems}`;
  });
  const passed = results.filter((r) => r.passed).length;
  return `Kit evals (${mode === 'check' ? 'golden answers, offline' : 'model answers'}): ${passed}/${results.length} passed\n${lines.join('\n')}`;
}
