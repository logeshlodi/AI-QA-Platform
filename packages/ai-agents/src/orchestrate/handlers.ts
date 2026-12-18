// The nine step handlers of an orchestrated run (Phase 11, Sprint A3). Each handler is a thin
// wrapper around an agent that already exists: it reads what the earlier steps handed on (through
// their schemas), calls the agent, writes the step's Markdown beside the run's checkpoint, and returns
// a short output for the next step. What touches the outside world (writing specs, starting
// browsers, finding locator fixes) comes in as a dependency, so the CLI passes the real thing and
// tests pass fakes, and every step has a rules-only path when no model is set.
import { z } from 'zod';
import type { AgentCallOptions } from '../agent-call';
import { reportBug, renderBugReport, bugSlug, type BugReport } from '../bug/agent';
import {
  defaultTriage,
  executePlan,
  type ExecutedTest,
  type ExecutionPlan,
  type ExecutionRunner,
  type ExecutionTarget,
  type FailureTriage,
} from '../execution/agent';
import type { ConditionsPlan, PlanSpec, RunTriage } from '../handoffs';
import type { HealingReview } from '../healing/agent';
import { noteRelease, renderReleaseNote } from '../release/agent';
import { reportRun, type RunFacts } from '../reporter/agent';
import { analyseStory, renderRequirement } from '../requirement/agent';
import type { Retriever } from '../retrieve';
import { firstLine } from '../triage/context';
import type { StepHandler } from '../workflow';
import { gatesForRelease } from './gates';
import { planFromConditions, planIsEmpty, renderConditionsPlan, type OrchestrationStep } from './plan';
import { stepOutput, type StepOutput } from './steps';

/** What the generate step gets back: specs that passed their checks and were written, and the rest. */
export interface GeneratedSpecs {
  specs: Pick<PlanSpec, 'path' | 'tests'>[];
  rejected: { scenario: string; errors: string[] }[];
  /** Why nothing was generated, when nothing was (no model, for example). */
  reason?: string;
}

export interface OrchestrationDeps extends AgentCallOptions {
  /** Search over the repository, so the requirement step can find specs that already cover the story. */
  retriever?: Retriever;
  /** Writes a spec per scenario. Without it the run tests the story with the specs it is given. */
  generate?: (plan: ConditionsPlan) => Promise<GeneratedSpecs>;
  /** Runs specs. Without it nothing runs and the tests gate stays open. */
  runner?: ExecutionRunner;
  /** Who decides each failure. Default: Triage, rules only unless a model is set. */
  triageFailure?: FailureTriage;
  /** Finds locator fixes for failures the tests caused, as proposals only. */
  proposeHeals?: (failures: RunTriage[]) => Promise<HealingReview[]>;
  /**
   * Files a bug report in a tracker and returns the issue, or nothing when it only planned the
   * request (a dry run). Given the report and the name its Markdown was written under. Without it
   * the bug step only writes Markdown.
   */
  fileBug?: (report: BugReport, artifact?: string) => Promise<{ key: string; url: string } | undefined>;
  /** Writes one of the run's Markdown files and returns its name; without it nothing is written. */
  writeArtifact?: (name: string, text: string) => string | undefined;
  /** The release the note is for. Default: the story's title. */
  release?: string;
  /** For tests: a fixed clock. */
  now?: () => Date;
}

const executeInput = z.object({ specs: z.array(z.string()).default([]) });
const requirementInput = z.object({ story: z.string().min(1) });

const unique = <T>(items: T[]) => [...new Set(items)];

/** The handlers for every step, by step kind. */
export function orchestrationHandlers(deps: OrchestrationDeps = {}): Record<OrchestrationStep, StepHandler> {
  const agent: AgentCallOptions = {
    ...(deps.model ? { model: deps.model } : {}),
    ...(deps.log ? { log: deps.log } : {}),
    ...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
    ...(deps.guardrails ? { guardrails: deps.guardrails } : {}),
  };
  const write = (name: string, text: string) => deps.writeArtifact?.(name, text);
  const clock = deps.now ?? (() => new Date());

  const requirement: StepHandler = async ({ input }): Promise<StepOutput<'requirement'>> => {
    const { story } = requirementInput.parse(input);
    const report = await analyseStory(story, {
      ...agent,
      ...(deps.retriever ? { retriever: deps.retriever } : {}),
    });
    const coveringSpecs = unique(
      report.coverage.flatMap((c) => c.passages.map((p) => p.path)).filter((p) => p.endsWith('.spec.ts')),
    );
    return {
      conditions: report.conditions,
      coveringSpecs,
      uncovered: report.uncovered,
      searched: report.searched,
      source: report.source,
      ...(report.reason ? { reason: report.reason } : {}),
      artifact: write('requirement.md', renderRequirement(report)),
    };
  };

  const plan: StepHandler = async ({ results }): Promise<StepOutput<'plan'>> => {
    const { conditions } = stepOutput(results, 'requirement');
    const planned = planFromConditions(conditions);
    return {
      plan: planned,
      empty: planIsEmpty(planned),
      artifact: write('plan.md', renderConditionsPlan(planned)),
    };
  };

  const generate: StepHandler = async ({ results }): Promise<StepOutput<'generate'>> => {
    const { plan: planned, empty } = stepOutput(results, 'plan');
    if (empty) return { specs: [], rejected: [], reason: 'the plan has no scenario to write' };
    if (!deps.generate) return { specs: [], rejected: [], reason: 'no spec generator was given' };
    const generated = await deps.generate(planned);
    return {
      specs: generated.specs.map((s) => ({ path: s.path, tests: s.tests })),
      rejected: generated.rejected.map((r) => ({ scenario: r.scenario, errors: r.errors.slice(0, 5) })),
      ...(generated.reason ? { reason: generated.reason } : {}),
    };
  };

  const execute: StepHandler = async ({ input, results }): Promise<StepOutput<'execute'>> => {
    const named = executeInput.parse(input ?? {}).specs;
    const written = stepOutput(results, 'generate').specs.map((s) => s.path);
    const covering = stepOutput(results, 'requirement').coveringSpecs;
    // The story's own specs first: what was written for it is the riskiest, as nothing has run it yet.
    const targets: ExecutionTarget[] = [
      ...written.map((spec) => target(spec, 'high', 'written for this story in this run')),
      ...named.map((spec) => target(spec, 'medium', 'named for this story')),
      ...covering.map((spec) => target(spec, 'medium', 'the search found it covering a condition')),
    ].filter((t, i, all) => all.findIndex((x) => x.spec === t.spec) === i);
    const specs = targets.map((t) => t.spec);
    const none = {
      specs,
      runs: [],
      totals: { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 },
      failures: [],
      tests: [],
      durationMs: 0,
    };
    if (!specs.length) return { ...none, ran: false, reason: 'no spec tests this story yet' };
    if (!deps.runner) return { ...none, ran: false, reason: 'no test runner was given' };

    const executionPlan: ExecutionPlan = {
      targets,
      overBudget: [],
      uncovered: [],
      everything: false,
      source: 'rules',
    };
    const tests: ExecutedTest[] = [];
    const runner = deps.runner;
    const started = clock().getTime();
    const result = await executePlan(executionPlan, {
      // The tests are kept for the triage step, which decides each failure on its own, logged.
      runner: async (batch) => {
        const run = await runner(batch);
        tests.push(...run.tests);
        return run;
      },
      triageFailure: async () => undefined,
    });
    return {
      ran: true,
      specs,
      runs: result.runs,
      totals: result.totals,
      failures: result.failures.map((f) => f.handoff),
      tests: tests.map((t) => ({
        title: t.title,
        file: t.file,
        ...(t.project ? { project: t.project } : {}),
        status: t.status,
        ...(t.error ? { error: t.error.slice(0, 600) } : {}),
        attempts: Math.max(1, t.attempts),
        passedOnRetry: t.passedOnRetry,
      })),
      durationMs: Math.max(0, clock().getTime() - started),
    };
  };

  const triage: StepHandler = async ({ results }): Promise<StepOutput<'triage'>> => {
    const run = stepOutput(results, 'execute');
    const decide = deps.triageFailure ?? defaultTriage(agent);
    const verdicts: StepOutput<'triage'>['verdicts'] = [];
    for (const failure of run.failures) {
      const next = await decide(failure, run.tests);
      verdicts.push({ failure, ...(next ? { next } : {}) });
    }
    return { verdicts };
  };

  // A report that could not be filed stays written: the run goes on, and the reason is kept so the
  // report can be filed later with `aiqa agents file-bug`.
  const fileOne = async (report: BugReport, artifact?: string) => {
    if (!deps.fileBug) return {};
    try {
      const issue = await deps.fileBug(report, artifact);
      return issue ? { issue } : {};
    } catch (err) {
      return { notFiled: firstLine(err instanceof Error ? err.message : String(err)).slice(0, 300) };
    }
  };

  const bug: StepHandler = async ({ results }): Promise<StepOutput<'bug'>> => {
    const reports: StepOutput<'bug'>['reports'] = [];
    const names = new Set<string>();
    for (const v of stepOutput(results, 'triage').verdicts) {
      if (v.next?.next !== 'bug') continue;
      const report = await reportBug({ failure: v.failure, verdict: v.next }, agent);
      let name = `bugs/${bugSlug(report.title)}.md`;
      for (let n = 2; names.has(name); n++) name = `bugs/${bugSlug(report.title)}-${n}.md`;
      names.add(name);
      const artifact = write(name, renderBugReport(report));
      reports.push({
        title: report.title,
        severity: report.severity,
        test: v.failure.test.title,
        artifact,
        ...(await fileOne(report, artifact)),
      });
    }
    return { reports };
  };

  const heal: StepHandler = async ({ results }): Promise<StepOutput<'heal'>> => {
    const failures = stepOutput(results, 'triage')
      .verdicts.filter((v) => v.next?.next === 'heal')
      .map((v) => v.failure);
    if (!failures.length) return { testFailures: 0, proposals: [] };
    if (!deps.proposeHeals)
      return { testFailures: failures.length, proposals: [], reason: 'no heal store was given' };
    // Proposals only: a fix is written by `aiqa agents heal-review --apply`, with a person's yes.
    const reviews = await deps.proposeHeals(failures);
    return {
      testFailures: failures.length,
      proposals: reviews
        .filter((r) => r.status === 'proposed')
        .map((r) => ({
          locatorKey: r.locatorKey,
          status: r.status,
          ...(r.title ? { title: r.title } : {}),
          ...(r.reason ? { reason: r.reason } : {}),
        })),
    };
  };

  const report: StepHandler = async ({ results }): Promise<StepOutput<'report'>> => {
    const run = stepOutput(results, 'execute');
    if (!run.ran) {
      const text = `# Run summary\n\nNo tests ran: ${run.reason ?? 'no specs'}.\n`;
      return { source: 'rules', reason: 'no tests ran', artifact: write('report.md', text) };
    }
    const facts = runFactsOf(
      run,
      stepOutput(results, 'triage'),
      results.get('execute')?.startedAt ?? clock().toISOString(),
    );
    const summary = await reportRun(facts, agent);
    return {
      passRate: facts.passRate,
      source: summary.source,
      ...(summary.reason ? { reason: summary.reason } : {}),
      artifact: write('report.md', summary.markdown),
    };
  };

  const release: StepHandler = async ({ results }): Promise<StepOutput<'release'>> => {
    const requirementOut = stepOutput(results, 'requirement');
    const gates = gatesForRelease(deps.release ?? requirementOut.conditions.story.title, {
      requirement: requirementOut,
      plan: stepOutput(results, 'plan'),
      generate: stepOutput(results, 'generate'),
      execute: stepOutput(results, 'execute'),
      triage: stepOutput(results, 'triage'),
      bug: stepOutput(results, 'bug'),
      heal: stepOutput(results, 'heal'),
    });
    const note = await noteRelease(gates, agent);
    return {
      decision: note.decision,
      headline: note.headline,
      gates: note.gates,
      source: note.source,
      ...(note.reason ? { reason: note.reason } : {}),
      artifact: write('release-note.md', renderReleaseNote(note)),
    };
  };

  return { requirement, plan, generate, execute, triage, bug, heal, report, release };
}

function target(spec: string, risk: ExecutionTarget['risk'], why: string): ExecutionTarget {
  return { spec, risk, why, source: 'rules', score: risk === 'high' ? 2 : 1 };
}

/** The reporter's facts from this run alone: the run history has no earlier run of a new story. */
export function runFactsOf(
  run: StepOutput<'execute'>,
  triaged: StepOutput<'triage'>,
  startedAt: string,
): RunFacts {
  const t = run.totals;
  const executed = t.total - t.skipped;
  const labels = new Map(
    triaged.verdicts.map((v) => [`${v.failure.test.file}::${v.failure.test.title}`, v.next?.label]),
  );
  return {
    suite: 'orchestrate',
    runId: run.runs.at(-1)?.runId ?? 'none',
    startedAt,
    durationMinutes: Math.round(run.durationMs / 6000) / 10,
    total: t.total,
    passed: t.passed,
    failed: t.failed,
    flaky: t.flaky,
    skipped: t.skipped,
    // The same sum as the reporting engine's: a flaky test passed in the end.
    passRate: executed === 0 ? 100 : Math.round(((t.passed + t.flaky) / executed) * 1000) / 10,
    failures: run.tests
      .filter((x) => x.status === 'failed')
      .map((x) => {
        const label = labels.get(`${x.file}::${x.title}`);
        return { title: x.title, error: firstLine(x.error), ...(label ? { label } : {}) };
      }),
    flakyTests: run.tests.filter((x) => x.status === 'flaky').map((x) => x.title),
    regressions: [],
  };
}
