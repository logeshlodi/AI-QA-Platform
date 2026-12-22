// The MCP tools that run the agents (plan, generate, heal, review), writing to the repository only
// when asked.
import fs from 'node:fs';
import path from 'node:path';
import {
  analyseStory,
  buildTriageContexts,
  bugInputOf,
  gatesReleaseSchema,
  generateSpec,
  MAX_STORY,
  MAX_TESTCASE_INPUT,
  noteRelease,
  planPage,
  readTestCases,
  renderBugReport,
  renderReleaseNote,
  renderRequirement,
  reportBug,
  reviewHeals,
  reviewSpec,
  testCaseScenario,
  triage,
  writeBugReport,
  type FileReview,
  type SpecCheck,
} from '@aiqa/ai-agents';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { PlatformData } from './server';

/** structuredContent for clients that read it, the same JSON as text for clients that do not. */
const reply = <T extends Record<string, unknown>>(data: T) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const FRAMEWORK = 'packages/playwright-framework';
/** Where a generated spec may go, relative to the UI framework: tests/generated/<name>.spec.ts. */
const GENERATED_SPEC = /^tests\/generated\/[a-z0-9][a-z0-9-]{0,80}\.spec\.ts$/;

const approveField = z
  .boolean()
  .default(false)
  .describe(
    'Write the result to the repository. Pass true only after a person has read the dry run and said yes, as the CLI asks.',
  );

export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'untitled';

/** A path inside the repository, or an error: the server never writes outside it. */
export function insideRoot(root: string, relative: string): string {
  const full = path.resolve(root, relative);
  const rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel))
    throw new Error(`${relative} is outside the repository.`);
  return full;
}

function writeInRepo(data: PlatformData, relative: string, text: string): string {
  if (!data.root) throw new Error('Writing is off: this server was started without a repository root.');
  const full = insideRoot(data.root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
  return path.relative(data.root, full).replaceAll('\\', '/');
}

/**
 * The generator's check here: the review rules on the spec, with no must-fix finding. A spec is not
 * run from the MCP server (that starts browsers), so a written spec is still run by the person or by
 * `aiqa agents generate`, which runs it N times in a row.
 */
export function rulesCheck(file: string): SpecCheck {
  return async (code) => {
    const review = await reviewSpec(`${FRAMEWORK}/${file}`, code, { useModel: false });
    const must = review.findings.filter((f) => f.severity === 'must');
    return must.length
      ? { ok: false, errors: must.map((f) => `line ${f.line}: ${f.message} (${f.rule})`).join('\n') }
      : { ok: true };
  };
}

const scenarioSchema = z.object({
  title: z.string().min(3).max(120),
  steps: z.array(z.string().min(2).max(200)).min(1).max(10),
  expected: z.array(z.string().min(2).max(200)).min(1).max(6),
});

const summaryOf = (r: FileReview) => ({
  file: r.file,
  mustFix: r.findings.filter((f) => f.severity === 'must').length,
  findings: r.findings,
  ...(r.modelNote ? { modelNote: r.modelNote } : {}),
});

/**
 * The agents that the CLI runs, as MCP tools (Phase 12, I8): planner, generator, spec reviewer,
 * healing review, requirement, bug, release and test case to automation. Each returns what the CLI
 * prints. A tool that writes (a plan, a spec, a locator patch, a bug report) gives a dry run and
 * writes only when the caller passes `approve: true`, the CLI's --apply; it writes inside the
 * repository and nowhere else. Filing a bug in a tracker stays in the CLI (`aiqa agents file-bug`).
 */
export function registerAgentTools(server: McpServer, data: PlatformData): void {
  const call = { model: data.model, log: data.log, timeoutMs: data.timeoutMs };
  const examples = () => data.examples?.() ?? [];

  server.registerTool(
    'plan_page',
    {
      description:
        "The planner agent: a test plan for one page from its accessibility tree (Playwright MCP's browser_snapshot gives one). Needs the platform's model. Dry run unless approve is true, which writes specs/<name>.plan.md in the UI framework.",
      inputSchema: z.object({
        name: z.string().min(1).max(60).describe('The plan name, e.g. "inventory".'),
        url: z.string().url().max(500),
        snapshot: z.string().min(1).max(40_000).describe('The page accessibility tree.'),
        focus: z.string().max(300).optional(),
        approve: approveField,
      }),
    },
    async ({ name, url, snapshot, focus, approve }) => {
      const result = await planPage({ name, url, snapshot, focus, seed: 'tests/seed.spec.ts' }, call);
      if (!result.markdown) return reply({ written: false, reason: result.reason ?? 'No plan.' });
      const file = `${FRAMEWORK}/specs/${slugOf(name)}.plan.md`;
      return reply({
        written: approve,
        file: approve ? writeInRepo(data, file, result.markdown) : file,
        scenarios: result.plan?.scenarios.length ?? 0,
        markdown: result.markdown,
      });
    },
  );

  server.registerTool(
    'generate_spec',
    {
      description:
        "The generator agent: one Playwright spec for one planned scenario, in the project's style, retried once with the errors when the review rules find a must-fix. Needs the platform's model. The spec is not run here. Dry run unless approve is true, which writes it under tests/generated/ in the UI framework.",
      inputSchema: z.object({
        scenario: scenarioSchema,
        file: z.string().regex(GENERATED_SPEC).describe('e.g. tests/generated/sort-by-price.spec.ts'),
        url: z.string().url().max(500),
        approve: approveField,
      }),
    },
    async ({ scenario, file, url, approve }) => {
      const result = await generateSpec(
        { scenario, file, examples: examples(), url },
        rulesCheck(file),
        call,
      );
      const passed = result.status === 'passed';
      return reply({
        status: result.status,
        attempts: result.attempts,
        written: approve && passed,
        file:
          approve && passed
            ? writeInRepo(data, `${FRAMEWORK}/${file}`, result.code!)
            : `${FRAMEWORK}/${file}`,
        ...(result.code ? { code: result.code } : {}),
        ...(result.errors ? { errors: result.errors } : {}),
        note: 'Checked by the review rules only. Run it before keeping it: aiqa agents generate runs a spec N times.',
      });
    },
  );

  server.registerTool(
    'review_spec',
    {
      description:
        "The spec review agent: a spec or page object checked against CONTRIBUTING's coding standards, by rules with line numbers and, when a model is configured, by the model. Reads only.",
      inputSchema: z.object({
        file: z.string().min(1).max(300).describe('Repository-relative path, which decides the rules.'),
        content: z.string().min(1).max(60_000),
        useModel: z.boolean().default(true),
      }),
    },
    async ({ file, content, useModel }) =>
      reply(summaryOf(await reviewSpec(file, content, { ...call, useModel }))),
  );

  server.registerTool(
    'review_heals',
    {
      description:
        'The healing review agent: for each healed locator, the one-line page-object patch and a pull-request description. Dry run unless approve is true, which writes every ready patch into its page object (no branch, no commit).',
      inputSchema: z.object({ approve: approveField }),
    },
    async ({ approve }) => {
      if (approve && !data.root) throw new Error('Writing is off: this server has no repository root.');
      const reviews = await reviewHeals(data.heals(), {
        ...call,
        root: data.root ?? '.',
        sources: data.sources?.() ?? [],
        apply: approve,
        approve: () => Promise.resolve(approve),
        memory: data.decisions,
        reviewer: 'mcp client',
      });
      return reply({ written: reviews.filter((r) => r.status === 'applied').length, reviews });
    },
  );

  server.registerTool(
    'analyse_story',
    {
      description:
        "The requirement agent: a story's testable conditions, the gaps a tester would raise worded as questions for the product owner and, with the knowledge index on, what in the repository already covers each condition. Reads only.",
      inputSchema: z.object({ story: z.string().min(1).max(MAX_STORY) }),
    },
    async ({ story }) => {
      const report = await analyseStory(story, call);
      return reply({ markdown: renderRequirement(report), report });
    },
  );

  server.registerTool(
    'draft_bugs',
    {
      description:
        'The bug agent: a bug report with its evidence for each failure of a run that Triage calls a product bug. Dry run unless approve is true, which writes each report under .aiqa/bugs. Filing in Jira or Azure Boards stays in the CLI (aiqa agents file-bug).',
      inputSchema: z.object({
        runId: z.string().optional(),
        suite: z.string().default('ui').describe('With no run id: the latest run of this suite.'),
        limit: z.number().int().min(1).max(10).default(5),
        approve: approveField,
      }),
    },
    async ({ runId, suite, limit, approve }) => {
      if (approve && !data.root) throw new Error('Writing is off: this server has no repository root.');
      const runs = data.runs();
      const id =
        runId ??
        [...runs]
          .filter((r) => r.run.suite === suite)
          .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt))
          .at(-1)?.run.id;
      const bugs = [];
      const skipped = [];
      for (const ctx of id ? buildTriageContexts(runs, id).slice(0, limit) : []) {
        const verdict = await triage(ctx, { ...call, memory: data.decisions });
        const input = bugInputOf(ctx, verdict);
        if (!input) {
          skipped.push({ testId: ctx.testId, title: ctx.title, label: verdict.label });
          continue;
        }
        const report = await reportBug(input, call);
        const file = approve
          ? path
              .relative(data.root!, writeBugReport(insideRoot(data.root!, '.aiqa/bugs'), report))
              .replaceAll('\\', '/')
          : undefined;
        bugs.push({
          title: report.title,
          severity: report.severity,
          source: report.source,
          ...(file ? { file } : {}),
          markdown: renderBugReport(report),
        });
      }
      return reply({ runId: id ?? null, written: approve ? bugs.length : 0, bugs, skipped });
    },
  );

  server.registerTool(
    'release_note',
    {
      description:
        "The release agent: a go or no-go note from every gate's result; go only when every gate passed, whatever the model says. Reads only.",
      inputSchema: gatesReleaseSchema,
    },
    async (gates) => {
      const note = await noteRelease(gates, call);
      return reply({ decision: note.decision, markdown: renderReleaseNote(note), note });
    },
  );

  server.registerTool(
    'automate_test_case',
    {
      description:
        "Test case to automation: reads a written test case (manual steps, Gherkin or a table), shows it back as the platform understood it, and writes a spec for each case with the generator, checked by the review rules. Needs the platform's model for the spec. Dry run unless approve is true, which writes the specs under tests/generated/.",
      inputSchema: z.object({
        text: z.string().min(1).max(MAX_TESTCASE_INPUT),
        url: z
          .string()
          .url()
          .max(500)
          .optional()
          .describe('The page the cases start on, when a case names none.'),
        approve: approveField,
      }),
    },
    async ({ text, url, approve }) => {
      const cases = readTestCases(text, { source: 'mcp' });
      const specs = [];
      for (const tc of cases) {
        const file = `tests/generated/${slugOf(tc.id)}.spec.ts`;
        const result = await generateSpec(
          { scenario: testCaseScenario(tc), file, examples: examples(), url: tc.url ?? url ?? '' },
          rulesCheck(file),
          call,
        );
        const passed = result.status === 'passed';
        specs.push({
          id: tc.id,
          title: tc.title,
          steps: tc.steps.length,
          status: result.status,
          written: approve && passed,
          file:
            approve && passed
              ? writeInRepo(data, `${FRAMEWORK}/${file}`, result.code!)
              : `${FRAMEWORK}/${file}`,
          ...(result.code ? { code: result.code } : {}),
          ...(result.errors ? { errors: result.errors } : {}),
        });
      }
      return reply({
        cases: cases.length,
        specs,
        note: 'Checked by the review rules only. aiqa automate --generate --run runs each spec in Chromium before it is kept.',
      });
    },
  );
}
