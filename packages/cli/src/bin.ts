// Read .env before anything else looks at process.env.
import './load-env-file';
import path from 'node:path';
import {
  CI_SYSTEMS,
  INIT_TYPES,
  PROJECT_KINDS,
  renderInit,
  renderProject,
  writeProject,
  type ProjectKind,
} from '@aiqa/templates';
import { initAnswers, initSummary, terminalAsk, type InitFlags } from './commands/init';
import { changedTrackedFiles, commitHealBranch, writeHealPatches } from './commands/heal-branch';
import { formatPlanScore, HEAL_TASK, HEAL_TASK_FILE, scoreHeal, scorePlan } from './commands/compare';
import { chromium } from '@playwright/test';
import {
  ConfigError,
  quarantineFile,
  readQuarantine,
  resolveTarget,
  targetNames,
  targetUrl,
  writeQuarantine,
  type TargetName,
} from '@aiqa/shared';
import { formatQuarantine } from './commands/quarantine';
import { publishResults, RESULT_TARGETS, resultsAdapter, type PublishFlags } from './commands/results';
import { notifyEnv, runNotify, type NotifyFlags } from './commands/notify';
import {
  BUG_TRACKERS,
  bugTracker,
  fileBugReport,
  filedIssue,
  readReportData,
  runBugFiler,
  saveReportData,
} from './commands/file-bug';
import { fileStory, storyTracker } from './commands/jira-story';
import {
  fetchStory,
  fetchTestCase,
  isStoryId,
  noTestCaseError,
  STORY_TRACKERS,
} from './commands/story-source';
import {
  formatSavedRuns,
  formatWorkflowState,
  listSavedRuns,
  readPlanFile,
  workflowHandlers,
} from './commands/workflow';
import {
  formatAsk,
  formatHits,
  formatIndexReport,
  formatIndexStatus,
  formatAnswerEval,
  formatRetrievalEval,
} from './commands/rag';
import { syncKnowledge } from './commands/knowledge';
import {
  checkRepository,
  clearRecords,
  pullRequirements,
  REQUIREMENTS_DIR,
  setHook,
} from './commands/jira-memory';
import { jiraLogin, jiraLogout, readToken, useStoredJiraToken } from './commands/jira-login';
import {
  AB_EXCLUDED_SOURCES,
  abVerdict,
  agentRetriever,
  formatAb,
  withoutSources,
  type AbRow,
} from './commands/retrieval';
import {
  ask,
  buildContext,
  chooseEmbedder,
  collectDocuments,
  knowledgeSourcesFrom,
  DOCUMENT_KINDS,
  indexDocuments,
  indexStatus,
  knowledgeRetriever,
  MemoryVectorStore,
  SqliteVectorStore,
  openStore,
  parseFilterFlags,
  PgVectorStore,
  GOLDEN_FILE,
  HOLDOUT_FILE,
  readGolden,
  readNegatives,
  runAnswerEval,
  runRetrievalEval,
  sampleEvalQuestions,
  lookupThenSearch,
  readDomainRecords,
  chooseRewriter,
  REWRITE_MODES,
  type RewriteMode,
  chooseReranker,
  RERANK_MODES,
  type RerankMode,
  compareRagRuns,
  formatGate,
  type EmbedderChoice,
  type GateRun,
  type FaithfulnessJudge,
  type FilterFlags,
  type SearchFilter,
  type VectorStore,
} from '@aiqa/rag-engine';
import { createProvider } from '@aiqa/ai-engine';
import { trace } from './commands/trace';
import { insideDir } from './commands/paths';
import { Argument, Command, InvalidArgumentError, Option } from 'commander';
import { ENTITIES, makeData, type Entity } from './commands/data';
import {
  formatFlaky,
  formatHistory,
  formatPerf,
  formatProducts,
  loadAllRuns,
  loadRuns,
  setProduct,
} from './commands/history';
import { formatFiles, renderPage, writeFiles } from './commands/new-page';
import { formatList, runQuiz, runReview } from './commands/quiz';
import { changedFiles, formatSelection, stagedFiles } from './commands/select';
import { playwrightRunner } from './commands/execute';
import { formatOrchestration, healProposer, preApproved, specGenerator } from './commands/orchestrate';
import {
  AUTOMATE_FORMATS,
  automateSpecFile,
  draftSpec,
  formatShowBack,
  mapForGeneration,
  readTestCaseFile,
  saveGeneration,
  saveTestCases,
} from './commands/automate';
import {
  approvalBranch,
  approveAutomation,
  openApprovalPullRequest,
  writeEvidence,
} from './commands/automate-approve';
import { browserRunner, chromiumRunner } from './commands/automate-run';
import { runReleaseCheck } from './commands/release';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import {
  createRunRepository,
  HISTORY_DIR,
  pipelineName,
  metricTrends,
  productAnalytics,
  renderPdfReport,
  reportInput,
  type ResultRecord,
  type StoredRun,
} from '@aiqa/reporting-engine';
import {
  askOnTerminal,
  rerunTest,
  formatAgentLog,
  formatHealingReviews,
  formatTriage,
  slug,
  specCheck,
} from './commands/agents';
import {
  buildTriageContexts,
  bugInputOf,
  reportBug,
  runAndFix,
  formatRunFix,
  assertionMap,
  newFileDiff,
  failedBrowser,
  otherBrowsers,
  runInBrowsers,
  type BrowserRun,
  type OtherBrowser,
  reviewGeneratedSpec,
  type RunFixResult,
  writeBugReport,
  readTraceSummary,
  chooseJudge,
  chooseModel,
  formatEval,
  formatQuality,
  QUALITY_EVALS,
  runQualityEval,
  AGENT_EVALS,
  edgeCaseData,
  errorSummary,
  generateSpec,
  huntFlaky,
  buildImportGraph,
  JsonlDecisionStore,
  JsonlRunLog,
  qualityTrends,
  qualityDrops,
  formatQualityTrend,
  formatJudgeTiming,
  compareModels,
  formatModelComparison,
  modelEnv,
  tokenUsage,
  formatCost,
  evalPromptVersion,
  promptScores,
  promptRegression,
  formatPromptRegression,
  tallyUngrounded,
  formatTally,
  fileKind,
  formatReviewMarkdown,
  readImpactMap,
  reviewSpec,
  runCommands,
  selectTests,
  planExecution,
  executePlan,
  defaultTriage,
  renderExecutionPlan,
  renderExecution,
  specHistory,
  planApiTests,
  TRIAGE_LABELS,
  triageDecision,
  type TriageLabel,
  rankA11yFindings,
  renderApiSpec,
  reportRun,
  noteRelease,
  renderReleaseNote,
  checkHandoff,
  runFacts,
  analyseStory,
  formatDraftStory,
  renderDraftStory,
  storyFromBug,
  storyFromGap,
  wordStory,
  ddlOf,
  formatSqlChecks,
  proposeSqlChecks,
  formatStoryTestCases,
  renderPlainTestCases,
  storyTestCases,
  renderRequirement,
  parsePlan,
  planPage,
  reviewHeals,
  runTriageEval,
  triage,
  checkKit,
  quarantineFromFindings,
  reviewQuarantine,
  formatKitEval,
  kitEvalPassed,
  runKitEvals,
  judge,
  RETRIEVE_SOURCES,
  type Retriever,
  FileCheckpointStore,
  orchestrate as runOrchestration,
  parseStory,
  orchestrationRunId,
  RUNS_DIR,
  resumeWorkflow,
  runWorkflow,
  type StepApprover,
  testCaseScenario,
  withPreRunChecks,
  AUTOMATE_EVAL_CASES,
  type AutomateEvalOutcome,
  calibrateSpecJudge,
  formatAutomateEval,
  readTestCases,
  type RunLog,
  summariseAutomateEval,
  timeForAnotherCase,
  type TestCase,
  TokenCountingLog,
  FAILURE_TO_BUG_TASKS,
  formatTaskEval,
  runFailureToBugTask,
  scoreTask,
  summariseTaskEval,
  type TaskScore,
} from '@aiqa/ai-agents';
import { createHealRepository, readPatchableSources } from '@aiqa/self-healing-engine';
import { loadEnv, parseEnv, resetEnvCache } from '@aiqa/shared';
import {
  formatCoverage,
  KINDS,
  LEVELS,
  pickQuestions,
  TOPICS,
  type Kind,
  type Level,
  type Topic,
} from '@aiqa/interview-learning';

const FRAMEWORK = path.resolve(__dirname, '..', '..', 'playwright-framework');
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const positiveInt = (value: string): number => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('must be a whole number above 0');
  return n;
};

const FRAMEWORK_STATE = path.join(FRAMEWORK, '.aiqa');
const SAUCE_SESSION = path.join(FRAMEWORK_STATE, 'auth', 'saucedemo-standard.json');

async function ariaSnapshotOf(url: string, storageState?: string): Promise<string> {
  // PW_CHANNEL=chrome or msedge uses an installed browser, as in playwright.config.ts.
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ storageState });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return await page.locator('body').ariaSnapshot();
  } finally {
    await browser.close();
  }
}

const program = new Command()
  .name('aiqa')
  .description(
    'AI-QA-Platform tools: generate tests, read run history, make test data, run agents, practise interviews',
  )
  .option(
    '--product <name>',
    "read only this product's runs (default: AIQA_PRODUCT, else every product); see `aiqa products`",
  );

program
  .command('new')
  .description('generate code')
  .command('page')
  .description('generate a page object and a starter spec; with --url, locators come from the live page')
  .argument('<name>', 'page name, e.g. "Login" or "order history"')
  .addOption(
    new Option('--target <target>', 'demo target the page belongs to')
      .choices(targetNames)
      .default('saucedemo'),
  )
  .option('--path <path>', 'path relative to the target base URL', '/')
  .option('--url', 'open the page and build locators from its accessibility tree')
  .option('--dry-run', 'print the files instead of writing them')
  .option('--force', 'overwrite existing files')
  .action(
    async (
      name: string,
      opts: { target: string; path: string; url?: boolean; dryRun?: boolean; force?: boolean },
    ) => {
      const pageUrl = new URL(opts.path, targetUrl(opts.target as TargetName)).toString();
      const ariaSnapshot = opts.url ? await ariaSnapshotOf(pageUrl) : undefined;
      const files = await formatFiles(
        FRAMEWORK,
        renderPage({
          name,
          site: opts.target,
          urlPath: opts.path,
          target: opts.target,
          ariaSnapshot,
        }),
      );
      if (opts.dryRun) {
        for (const f of files) console.log(`--- ${f.path}\n${f.content}`);
        return;
      }
      for (const written of writeFiles(FRAMEWORK, files, opts.force)) {
        console.log(`wrote packages/playwright-framework/${written.replaceAll('\\', '/')}`);
      }
      console.log(
        'Next: rename the locators, add actions, and register a fixture in src/fixtures/index.ts if specs share it.',
      );
    },
  );

program
  .command('history')
  .description('recent recorded runs, newest first')
  .option('--suite <suite>', 'only this suite, e.g. ui or api')
  .option('--limit <n>', 'how many runs', positiveInt, 15)
  .action((opts: { suite?: string; limit: number }) =>
    console.log(formatHistory(loadRuns(), opts.suite, opts.limit)),
  );

program
  .command('products')
  .description(
    'every product in the run history side by side: pass rate, green runs, flaky tests, heals, failures',
  )
  .option('--json', 'print the figures as JSON')
  .action((opts: { json?: boolean }) => {
    const all = loadAllRuns(HISTORY_DIR, 500);
    // The heal store is read only when the UI suite has made one; nothing is created here.
    let heals: { testId: string; outcome: 'healed' | 'refused' }[] = [];
    if (fs.existsSync(FRAMEWORK_STATE)) {
      const repo = createHealRepository(FRAMEWORK_STATE);
      try {
        heals = repo.listEvents();
      } finally {
        repo.close();
      }
    }
    const analytics = productAnalytics(all, heals);
    console.log(opts.json ? JSON.stringify(analytics, null, 2) : formatProducts(analytics));
  });

program
  .command('report')
  .description('the run history as a PDF report (the dashboard, printed by Chromium)')
  .argument('[format]', 'pdf', 'pdf')
  .option('--suite <suite>', 'only this suite, e.g. ui, api, load, agents')
  .option('--limit <n>', 'how many recent runs to read', positiveInt, 50)
  .option('--title <title>', 'title on the first page and in the footer')
  .option('--out <file>', 'where to write it (default .aiqa/reports/test-report-<date>.pdf)')
  .action(async (format: string, opts: { suite?: string; limit: number; title?: string; out?: string }) => {
    if (format !== 'pdf') throw new Error(`Unknown format "${format}". Only pdf for now.`);
    const runs = loadRuns(HISTORY_DIR, opts.limit);
    const { runs: chosen } = reportInput(runs, opts);
    if (chosen.length === 0)
      throw new Error(
        `No recorded runs${opts.suite ? ` for suite "${opts.suite}"` : ''}. Run a suite first.`,
      );
    const out = path.resolve(
      opts.out ??
        path.join(REPO_ROOT, '.aiqa', 'reports', `test-report-${new Date().toISOString().slice(0, 10)}.pdf`),
    );
    const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
    try {
      const pdf = await renderPdfReport(browser, runs, opts);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, pdf);
      console.log(
        `wrote ${path.relative(process.cwd(), out)} (${chosen.length} runs, ${Math.round(pdf.length / 1024)} KB)`,
      );
    } finally {
      await browser.close();
    }
  });

program
  .command('flaky')
  .description('tests that passed only on retry or flipped between runs')
  .action(() => console.log(formatFlaky(loadRuns())));

// Traceability: requirements.json against the specs' requirement() annotations.
program
  .command('trace')
  .description(
    'each requirement in requirements.json and the specs that cover it (requirement() annotations)',
  )
  .option('--strict', 'exit 1 when a requirement has no test')
  .action((opts: { strict?: boolean }) => {
    const { text, uncovered } = trace(REPO_ROOT);
    console.log(text);
    if (opts.strict && uncovered) process.exitCode = 1;
  });

// Flaky quarantine: quarantine.json (see packages/shared/src/quarantine.ts).
const quarantine = program
  .command('quarantine')
  .description('tests taken out of the gate because they are flaky: list, add, release, review');

quarantine
  .command('list', { isDefault: true })
  .description('the quarantined tests, with their progress towards release')
  .action(() => {
    const tests = readQuarantine();
    console.log(formatQuarantine(tests, reviewQuarantine(tests, loadRuns())));
  });

quarantine
  .command('add')
  .description('quarantine a test by its title')
  .requiredOption('--title <title>', "the test's title as in test('…')")
  .requiredOption('--reason <reason>', 'why: the evidence, and the ticket that fixes it')
  .option('--suite <suite>', 'its suite', 'ui')
  .option('--file <file>', 'its spec file')
  .option('--by <name>', 'who decided', process.env.USERNAME ?? process.env.USER ?? 'unknown')
  .action((opts: { title: string; reason: string; suite: string; file?: string; by: string }) => {
    const tests = readQuarantine();
    if (tests.some((t) => t.suite === opts.suite && t.title === opts.title))
      return console.log(`"${opts.title}" is already in quarantine.`);
    tests.push({
      title: opts.title,
      file: opts.file,
      suite: opts.suite,
      reason: opts.reason,
      addedBy: opts.by,
      since: new Date().toISOString(),
      releaseAfter: 10,
    });
    writeQuarantine(tests);
    console.log(
      `Quarantined "${opts.title}" in ${path.relative(process.cwd(), quarantineFile())}. Commit the file.`,
    );
  });

quarantine
  .command('release')
  .description('take a test out of quarantine (it is fixed, or it passed its green runs)')
  .argument('<title>', "the test's title")
  .action((title: string) => {
    const tests = readQuarantine();
    const rest = tests.filter((t) => t.title !== title);
    if (rest.length === tests.length) {
      process.exitCode = 1;
      return console.log(`"${title}" is not in quarantine.`);
    }
    writeQuarantine(rest);
    console.log(`Released "${title}". Commit quarantine.json.`);
  });

quarantine
  .command('review')
  .description('release every test that passed its quarantine runs in a row (10 by default)')
  .option('--apply', 'write the releases to quarantine.json (otherwise only report them)')
  .action((opts: { apply?: boolean }) => {
    const tests = readQuarantine();
    const reviews = reviewQuarantine(tests, loadRuns());
    console.log(formatQuarantine(tests, reviews));
    const released = reviews.filter((r) => r.release);
    if (!released.length) return console.log('\nNothing to release yet.');
    if (opts.apply) {
      writeQuarantine(tests.filter((t) => !released.some((r) => r.test === t)));
      console.log(`\nReleased ${released.length}. Commit quarantine.json.`);
    } else console.log(`\n${released.length} ready to release: run with --apply.`);
  });

program
  .command('perf')
  .description('performance metrics against their usual level: regressions first')
  .option('--all', 'list steady metrics too')
  .option('--fail-on-regression', 'exit with code 1 when a metric regressed (for CI)')
  .action((opts: { all?: boolean; failOnRegression?: boolean }) => {
    const trends = metricTrends(loadRuns());
    console.log(formatPerf(trends, opts.all));
    if (opts.failOnRegression && trends.some((t) => t.verdict === 'regressed')) process.exitCode = 1;
  });

program
  .command('data')
  .description('print seeded test data as JSON')
  .addArgument(new Argument('<entity>', 'what to make').choices(ENTITIES))
  .option('--count <n>', 'how many', positiveInt, 1)
  .option('--seed <n>', 'seed for reproducible data', positiveInt, 1)
  .action((entity: Entity, opts: { count: number; seed: number }) =>
    console.log(JSON.stringify(makeData(entity, opts.count, opts.seed), null, 2)),
  );

program
  .command('select')
  .description(
    'risk-based test selection: the specs a change can affect, riskiest first, with the reason for each',
  )
  .option(
    '--base <ref>',
    'compare with this branch or commit (the files a pull request would contain)',
    'origin/main',
  )
  .option('--files <paths...>', 'these changed files instead of asking git (repository-relative)')
  .option(
    '--budget <minutes>',
    'stop adding specs past this estimated time (changed specs always run)',
    Number,
  )
  .option('--no-model', 'rules only, even when a model is configured')
  .option('--wide', 'also run specs that load the changed code through a shared file without using it')
  .option('--run', 'run the selected specs now')
  .option('--json', 'print the selection as JSON (for CI)')
  .action(
    async (opts: {
      base: string;
      files?: string[];
      budget?: number;
      model: boolean;
      wide?: boolean;
      run?: boolean;
      json?: boolean;
    }) => {
      const root = path.resolve(FRAMEWORK, '..', '..');
      const change = opts.files
        ? { files: opts.files, diff: '', base: '(given)' }
        : changedFiles(root, opts.base);
      const model = opts.model ? chooseModel(loadEnv()) : undefined;
      const result = await selectTests(change.files, {
        root,
        graph: buildImportGraph(root),
        impact: readImpactMap(root),
        history: specHistory(loadRuns(undefined, 200)),
        budgetMs: opts.budget !== undefined ? opts.budget * 60_000 : undefined,
        includeShared: opts.wide,
        diff: change.diff,
        model,
        log: new JsonlRunLog(),
        timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
      });
      const commands = runCommands(root, result.selected);
      if (opts.json) return console.log(JSON.stringify({ ...result, commands }, null, 2));
      console.log(formatSelection(result, commands, model?.label ?? 'off'));
      if (opts.run) {
        if (result.everything)
          return console.log('\nEverything is affected: run "pnpm test:ui" and the other suites.');
        for (const command of commands) {
          console.log(`\n> ${command}`);
          // runCommands builds these from the repository's own test map, not from the request.
          const r = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true }); // nosemgrep
          if (r.status !== 0) process.exitCode = r.status ?? 1;
        }
      }
    },
  );

program
  .command('quiz')
  .description('interview questions from the learning path: answer, reveal the outline, mark yourself')
  .addOption(new Option('--topic <topic>', 'only this topic').choices(TOPICS))
  .addOption(new Option('--level <level>', 'only this level').choices(LEVELS))
  .addOption(new Option('--kind <kind>', 'only this kind of question').choices(KINDS))
  .option('--review', 'spaced repetition: questions due today first, progress kept in .aiqa/quiz')
  .option('--count <n>', 'how many questions', positiveInt, 10)
  .option('--seed <n>', 'seed for a repeatable selection', positiveInt)
  .option('--list', 'print the questions with their answers, no prompts')
  .option('--coverage', 'how many questions each topic has')
  .action(
    async (opts: {
      topic?: Topic;
      level?: Level;
      kind?: Kind;
      review?: boolean;
      count: number;
      seed?: number;
      list?: boolean;
      coverage?: boolean;
    }) => {
      if (opts.coverage) return console.log(formatCoverage());
      const pick = {
        topic: opts.topic,
        level: opts.level,
        kind: opts.kind,
        count: opts.count,
        seed: opts.seed,
      };
      if (opts.list) return console.log(formatList(pickQuestions(pick)));
      // Practice, not a gate: the exit code stays 0 whatever the score.
      if (opts.review) await runReview(pick);
      else await runQuiz(pick);
    },
  );

const agents = program.command('agents').description('run the AI agents and read their log');

agents
  .command('triage')
  .description('why each failed test of a run failed: product, test, flaky or environment')
  .option('--run <id>', 'a recorded run id (default: the latest run of the suite)')
  .option('--suite <suite>', 'the suite whose latest run to triage', 'ui')
  .option('--limit <n>', 'at most this many tests', positiveInt, 10)
  .action(async (opts: { run?: string; suite: string; limit: number }) => {
    const runs = loadRuns();
    const latest = runs
      .filter((r) => r.run.suite === opts.suite)
      .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt))
      .at(-1);
    const runId = opts.run ?? latest?.run.id;
    if (!runId) return console.log(`No recorded "${opts.suite}" run. Run "pnpm test:${opts.suite}" first.`);
    const model = chooseModel(loadEnv());
    const log = new JsonlRunLog();
    const items = [];
    for (const ctx of buildTriageContexts(runs, runId).slice(0, opts.limit)) {
      // The failed attempt's trace, when it was kept and is still on disk: what the browser did.
      if (ctx.tracePath && fs.existsSync(ctx.tracePath)) ctx.trace = readTraceSummary(ctx.tracePath);
      items.push({
        ctx,
        verdict: await triage(ctx, {
          model,
          log,
          memory: new JsonlDecisionStore(),
          retriever: agentRetriever('triage', loadEnv()),
          maxToolCalls: loadEnv().AGENT_MAX_TOOL_CALLS,
          timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
        }),
      });
    }
    console.log(formatTriage(items, model.label));
  });

agents
  .command('bug')
  .description(
    'a Markdown bug report, with its evidence, for each failure of a run that Triage calls product',
  )
  .option('--run <id>', 'a recorded run id (default: the latest run of the suite)')
  .option('--suite <suite>', 'the suite whose latest run to read', 'ui')
  .option('--limit <n>', 'at most this many failures to triage', positiveInt, 10)
  .option('--out <dir>', 'the folder the reports go to, inside the repository', '.aiqa/bugs')
  .addOption(
    new Option('--file <tracker>', 'also file each report in a tracker, with its evidence attached').choices([
      ...BUG_TRACKERS,
    ]),
  )
  .option('--project <key>', 'with --file jira: the project bugs go to (SHOP)')
  .option('--story <key>', 'with --file: the story the bugs are linked to (SHOP-12, or a work item id)')
  .option('--send', 'with --file: file them; without this each request is printed and nothing is sent')
  .action(
    async (opts: {
      run?: string;
      suite: string;
      limit: number;
      out: string;
      file?: string;
      project?: string;
      story?: string;
      send?: boolean;
    }) => {
      const outDir = insideDir(REPO_ROOT, opts.out);
      const runs = loadRuns();
      const latest = runs
        .filter((r) => r.run.suite === opts.suite)
        .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt))
        .at(-1);
      const runId = opts.run ?? latest?.run.id;
      if (!runId) return console.log(`No recorded "${opts.suite}" run. Run "pnpm test:${opts.suite}" first.`);
      const env = loadEnv();
      // Checked before any model call, so a tracker that is not set up stops the run at once.
      const tracker = opts.file
        ? bugTracker({ tracker: opts.file, project: opts.project, story: opts.story, send: opts.send }, env)
        : undefined;
      const model = chooseModel(env);
      const log = new JsonlRunLog();
      const written: string[] = [];
      for (const ctx of buildTriageContexts(runs, runId).slice(0, opts.limit)) {
        if (ctx.tracePath && fs.existsSync(ctx.tracePath)) ctx.trace = readTraceSummary(ctx.tracePath);
        const verdict = await triage(ctx, {
          model,
          log,
          memory: new JsonlDecisionStore(),
          retriever: agentRetriever('triage', env),
          maxToolCalls: env.AGENT_MAX_TOOL_CALLS,
          timeoutMs: env.AGENT_TIMEOUT_MS,
        });
        // Playwright saves the failure screenshot beside the trace, when the suite keeps one.
        const screenshot = ctx.tracePath && path.join(path.dirname(ctx.tracePath), 'test-failed-1.png');
        const input = bugInputOf(ctx, verdict, screenshot && fs.existsSync(screenshot) ? { screenshot } : {});
        if (!input) {
          console.log(`skip  ${ctx.title}: Triage says ${verdict.label}, not product`);
          continue;
        }
        const report = await reportBug(input, { model, log, timeoutMs: env.AGENT_TIMEOUT_MS });
        const file = writeBugReport(outDir, report);
        saveReportData(file, report);
        written.push(file);
        console.log(
          `bug   ${report.severity.padEnd(7)} ${report.title}\n      ${path.relative(REPO_ROOT, file)} (${report.source})`,
        );
        if (tracker) {
          const filed = await fileBugReport(tracker, report, file, {
            root: REPO_ROOT,
            tracker: opts.file!,
            story: opts.story,
          });
          console.log(filed.replace(/^/gm, '      '));
        }
      }
      const where = path.relative(REPO_ROOT, outDir) || '.';
      if (!written.length) console.log(`\nNo product failures in run ${runId}, so no bug reports.`);
      else if (!tracker)
        console.log(
          `\n${written.length} bug report(s) in ${where}. File them with aiqa agents file-bug --file jira or --file azure.`,
        );
      else if (!opts.send)
        console.log(
          `\n${written.length} bug report(s) in ${where}; nothing was filed. Add --send to file them.`,
        );
      else console.log(`\n${written.length} bug report(s) in ${where}, filed in ${opts.file}.`);
    },
  );

agents
  .command('file-bug')
  .description(
    'file bug reports written earlier by aiqa agents bug in a tracker, with their evidence attached',
  )
  .argument('<reports...>', 'the reports, as aiqa agents bug wrote them (.aiqa/bugs/*.md)')
  .addOption(new Option('--file <tracker>', 'the tracker').choices([...BUG_TRACKERS]).makeOptionMandatory())
  .option('--project <key>', 'with --file jira: the project bugs go to (SHOP)')
  .option('--story <key>', 'the story the bugs are linked to (SHOP-12, or a work item id)')
  .option('--send', 'file them; without this each request is printed and nothing is sent')
  .action(
    async (reports: string[], opts: { file: string; project?: string; story?: string; send?: boolean }) => {
      const tracker = bugTracker(
        { tracker: opts.file, project: opts.project, story: opts.story, send: opts.send },
        loadEnv(),
      );
      for (const report of reports) {
        const file = insideDir(REPO_ROOT, report);
        const filed = await fileBugReport(tracker, readReportData(file), file, {
          root: REPO_ROOT,
          tracker: opts.file,
          story: opts.story,
        });
        console.log(`${path.relative(REPO_ROOT, file)}\n${filed.replace(/^/gm, '  ')}`);
      }
      if (!opts.send) console.log('\nNothing was filed. Add --send to file them.');
    },
  );

/** A bug report written by aiqa agents bug, as the rules' story, the model's input and a filed issue. */
function storyOfBug(report: string) {
  const file = insideDir(REPO_ROOT, report);
  const data = readReportData(file);
  const filed = filedIssue(file);
  return {
    rules: storyFromBug(data),
    context: JSON.stringify({
      title: data.title,
      steps: data.steps,
      expected: data.expected,
      actual: data.actual,
    }),
    link: filed?.tracker === 'jira' ? filed.key : undefined,
  };
}

/** A story's conditions as the rules' story: the named ones, or the ones the search finds uncovered. */
async function storyOfGap(storyFile: string, named: string[], env: ReturnType<typeof loadEnv>) {
  const text = fs.readFileSync(insideDir(REPO_ROOT, storyFile), 'utf8');
  let ids = named;
  if (!ids.length) {
    const found = env.RAG_ENABLED ? knowledgeRetriever(env) : undefined;
    if (!found?.retriever)
      throw new ConfigError(
        'Name the conditions to write (--condition AC2): without a search index, what the repository covers is unknown.',
      );
    ids = (await analyseStory(text, { retriever: found.retriever })).uncovered;
    if (!ids.length) return undefined;
  }
  return { rules: storyFromGap(parseStory(text), ids), context: text, link: undefined };
}

agents
  .command('jira-story')
  .description(
    'a bug report or a coverage gap written as a story with acceptance criteria in Gherkin; --file jira files it',
  )
  .option('--bug <report>', 'a report written by aiqa agents bug (.aiqa/bugs/*.md)')
  .option('--gap <story>', 'a story file whose conditions nothing in the repository checks')
  .option(
    '--condition <ids...>',
    'with --gap: the conditions to write (AC2); without it, the ones the search finds uncovered',
  )
  .option('--out <file>', 'also write the story as Markdown to this file, inside the repository')
  .addOption(new Option('--file <tracker>', 'file the story in a tracker').choices(['jira']))
  .option('--project <key>', 'with --file jira: the project the story goes to (SHOP)')
  .option(
    '--link <key>',
    'with --file jira: the issue it came from (SHOP-12); a filed bug is linked by itself',
  )
  .option('--send', 'with --file: file it; without this the request is printed and nothing is sent')
  .option('--json', 'print the story as JSON')
  .action(
    async (opts: {
      bug?: string;
      gap?: string;
      condition?: string[];
      out?: string;
      file?: string;
      project?: string;
      link?: string;
      send?: boolean;
      json?: boolean;
    }) => {
      if (Boolean(opts.bug) === Boolean(opts.gap))
        throw new ConfigError('Give one of --bug <report> or --gap <story>.');
      const env = loadEnv();
      const call = { model: chooseModel(env), log: new JsonlRunLog(), timeoutMs: env.AGENT_TIMEOUT_MS };
      const drafted = opts.bug
        ? storyOfBug(opts.bug)
        : await storyOfGap(opts.gap!, opts.condition ?? [], env);
      if (!drafted) return console.log('The search finds every condition covered: no story to write.');
      const { rules, context } = drafted;
      const link = opts.link ?? drafted.link;
      const story = await wordStory(rules, context, call);
      if (opts.json) console.log(JSON.stringify(story, null, 2));
      else console.log(formatDraftStory(story));
      if (opts.out) {
        const out = insideDir(REPO_ROOT, opts.out);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, renderDraftStory(story));
        console.error(`\nWritten to ${path.relative(REPO_ROOT, out)}.`);
      }
      if (!opts.file) return;
      const tracker = storyTracker({ project: opts.project, link, send: opts.send }, env);
      console.log(`\n${await fileStory(tracker, story, link)}`);
      if (!opts.send) console.log('\nNothing was filed. Add --send to file it.');
    },
  );

agents
  .command('release')
  .description("a go or no-go note from every gate's result: go only when every gate passed")
  .requiredOption(
    '--gates <file>',
    'a JSON file: { "release": "…", "gates": [{ "name", "status", "detail", "owner" }] }',
  )
  .option('--out <file>', 'also write the note as Markdown to this file, inside the repository')
  .option('--strict', 'exit with code 1 when the note says no-go, for a pipeline step')
  .action(async (opts: { gates: string; out?: string; strict?: boolean }) => {
    const file = insideDir(REPO_ROOT, opts.gates);
    const out = opts.out ? insideDir(REPO_ROOT, opts.out) : undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${opts.gates} is not readable JSON: ${(error as Error).message}`);
    }
    // Checked here too, so a bad file is refused before any model is chosen.
    const handoff = checkHandoff('gates-release', parsed);
    const env = loadEnv();
    const note = await noteRelease(handoff, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    const text = renderReleaseNote(note);
    console.log(text);
    if (out) {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text);
      console.log(`Written to ${path.relative(REPO_ROOT, out)}.`);
    }
    if (opts.strict && note.decision === 'no-go') process.exitCode = 1;
  });

agents
  .command('eval')
  .description('score agents on their labelled cases with the configured model (exit code 1 below a gate)')
  .argument(
    '<agent>',
    `one of: all, generator, kit (the ai-kit skills and prompts), automate (test case to automation, 20 cases), tasks (a failure to a bug report, 12 whole tasks), ${AGENT_EVALS.map((e) => e.agent).join(', ')}`,
  )
  .option('--model-only', 'triage only: switch the rules off and measure the model alone')
  .option(
    '--ab',
    'run triage, generator, planner and healing-review again with the retrieve tool and compare (needs pnpm aiqa rag index)',
  )
  .option('--record', 'save the scores to the run history as suite "agents" (kit: "kit-evals")')
  .option('--check', 'kit only: score the golden answers offline, no model (what CI runs)')
  .option('--skill <name>', 'kit only: one skill or prompt')
  .option('--min-pass <pct>', 'kit only: fail only when fewer than this % of evals pass (default 100)')
  .option(
    '--budget <minutes>',
    'automate only: start no new case after this many minutes (the rest count as not started)',
  )
  .action(
    async (
      which: string,
      opts: {
        modelOnly?: boolean;
        ab?: boolean;
        record?: boolean;
        check?: boolean;
        skill?: string;
        minPass?: string;
        budget?: string;
      },
    ) => {
      if (which === 'kit') return kitEval(opts);
      if (which === 'automate') return automateEval(opts);
      if (which === 'tasks') return taskEval(opts);
      const env = loadEnv();
      const model = chooseModel(env);
      if (!model.model)
        throw new Error(
          'Agent evals measure the model: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example).',
        );
      const names = which === 'all' ? [...AGENT_EVALS.map((e) => e.agent), 'generator'] : [which];
      const unknown = names.filter((n) => n !== 'generator' && !AGENT_EVALS.some((e) => e.agent === n));
      if (unknown.length) throw new Error(`No eval for ${unknown.join(', ')}.`);
      const log = new JsonlRunLog();
      const ctx = { model, log, timeoutMs: env.AGENT_TIMEOUT_MS, openApi: undefined as unknown };
      if (names.includes('api-tester')) {
        try {
          ctx.openApi = await (
            await fetch(`${process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088'}/openapi.json`)
          ).json();
        } catch {
          console.log('api-tester: skipped, the order service is not running ("pnpm stack:up").');
          names.splice(names.indexOf('api-tester'), 1);
        }
      }
      const started = new Date().toISOString();
      const results: ResultRecord[] = [];
      const runId = randomUUID();
      let below = 0;
      // --ab: each agent that takes the retrieve tool runs twice, without and then with it, on the
      // laptop's index minus the sources that could hold a case's own answer (AB_EXCLUDED_SOURCES).
      let abRetriever: Retriever | undefined;
      if (opts.ab) {
        const found = knowledgeRetriever({ ...env, RAG_ENABLED: true });
        if (!found.retriever) throw new Error(`--ab needs the knowledge index: ${found.reason}.`);
        abRetriever = withoutSources(found.retriever, AB_EXCLUDED_SOURCES);
      }
      const abRows: AbRow[] = [];

      const evaluate = async (
        name: string,
        retriever: Retriever | undefined,
      ): Promise<{ total: number; correct: number; gate: number; attempts?: number }> => {
        const tag = retriever ? ' [rag]' : '';
        const project = retriever ? `${model.label} + retrieval` : model.label;
        const began = Date.now();
        const counted = tallyUngrounded(ctx.log);
        const runCtx = { ...ctx, log: counted.log, ...(retriever ? { retriever } : {}) };
        console.log(`\n${name}${tag}: running…`);
        let total = 0;
        let correct = 0;
        let gate = 0.8;
        let attempts: number | undefined;
        if (name === 'generator') {
          // Needs a browser and SauceDemo: scenario 1 of the checked-in plan must pass 3 runs.
          const plan = parsePlan(fs.readFileSync(path.join(FRAMEWORK, 'specs/inventory.plan.md'), 'utf8'));
          const file = 'tests/generated/eval-generator.spec.ts';
          const examples = [
            'tests/seed.spec.ts',
            'tests/journeys/checkout.spec.ts',
            'src/pages/saucedemo/inventory.page.ts',
          ].map((p) => ({
            path: p,
            code: fs.readFileSync(path.join(FRAMEWORK, p), 'utf8'),
          }));
          const result = await generateSpec(
            { scenario: plan.scenarios[0]!, file, examples, url: 'https://www.saucedemo.com/inventory.html' },
            specCheck(FRAMEWORK, file, 3),
            runCtx,
          );
          // A failed spec is kept for review outside the test folders, as `agents generate` does.
          if (result.status !== 'passed' && result.code) {
            const rejected = path.join(
              FRAMEWORK_STATE,
              'agents',
              'rejected',
              `eval-generator-${Date.now()}.spec.ts`,
            );
            fs.mkdirSync(path.dirname(rejected), { recursive: true });
            fs.writeFileSync(rejected, result.code);
            console.log(
              `  kept for review at ${path.relative(process.cwd(), rejected)}\n  ${errorSummary(result.errors)}`,
            );
          }
          fs.rmSync(path.join(FRAMEWORK, file), { force: true });
          total = 1;
          correct = result.status === 'passed' ? 1 : 0;
          attempts = result.attempts;
          console.log(`generator${tag}: ${result.status} after ${result.attempts} attempt(s)`);
          results.push({
            runId,
            testId: `generator:inventory-1${tag}`,
            retry: 0,
            title: 'generator › inventory scenario 1 passes 3 runs',
            file: 'agents/generator',
            project,
            status: correct ? 'passed' : 'failed',
            durationMs: Date.now() - began,
            errorMessage: result.status === 'passed' ? undefined : errorSummary(result.errors),
          });
        } else {
          const e = AGENT_EVALS.find((x) => x.agent === name)!;
          gate = e.gate;
          const report =
            name === 'triage' && opts.modelOnly
              ? await runTriageEval({ ...runCtx, skipRules: true })
              : await e.run(runCtx);
          total = report.total;
          correct = report.correct;
          console.log(formatEval(`${name}${tag} (${e.measures})`, report));
          const seen = new Map<string, number>(); // the run history keys results by test id: keep them unique
          for (const o of report.outcomes) {
            const n = (seen.get(o.id) ?? 0) + 1;
            seen.set(o.id, n);
            const id = `${n === 1 ? o.id : `${o.id} (${n})`}${tag}`;
            results.push({
              runId,
              testId: `${name}:${id}`,
              retry: 0,
              title: `${name} › ${id}`,
              file: `agents/${name}`,
              project,
              status: o.correct ? 'passed' : 'failed',
              durationMs: 0,
              errorMessage: o.correct ? undefined : `expected ${o.expected}, got ${o.actual} (${o.source})`,
            });
          }
        }
        const accuracy = total ? correct / total : 0;
        const ok = accuracy >= gate;
        if (!ok) below++;
        console.log(
          `${name}${tag}: ${correct}/${total} = ${Math.round(accuracy * 100)}%, gate ${Math.round(gate * 100)}% ${ok ? 'passed' : 'NOT reached'} (${((Date.now() - began) / 60000).toFixed(1)} min)`,
        );
        results.push({
          runId,
          testId: `${name}:gate${tag}`,
          retry: 0,
          title: `${name} › gate${tag}`,
          file: `agents/${name}`,
          project,
          status: ok ? 'passed' : 'failed',
          durationMs: Date.now() - began,
          metrics: {
            accuracy_pct: Math.round(accuracy * 1000) / 10,
            ungrounded: counted.tally.ungrounded,
            // The prompt version this score was measured with, for aiqa agents prompt-regression.
            ...(evalPromptVersion(name) === undefined ? {} : { prompt_version: evalPromptVersion(name)! }),
          },
        });
        console.log(`${name}${tag}: ${formatTally(counted.tally)}`);
        return { total, correct, gate, ...(attempts === undefined ? {} : { attempts }) };
      };

      for (const name of names) {
        const without = await evaluate(name, undefined);
        if (!abRetriever || !(name in RETRIEVE_SOURCES)) continue;
        const withRag = await evaluate(name, abRetriever);
        const row: AbRow = { agent: name, without, with: withRag };
        abRows.push(row);
        const share = (r: { correct: number; total: number }) => (r.total ? r.correct / r.total : 0);
        results.push({
          runId,
          testId: `${name}:retrieval-ab`,
          retry: 0,
          title: `${name} › with and without retrieval`,
          file: `agents/${name}`,
          project: `${model.label} + retrieval`,
          status: abVerdict(row) === 'keep' ? 'passed' : 'failed',
          durationMs: 0,
          errorMessage: abVerdict(row) === 'keep' ? undefined : abVerdict(row),
          metrics: { retrieval_delta_pct: Math.round((share(withRag) - share(without)) * 1000) / 10 },
        });
      }
      if (abRows.length) console.log(`\n${formatAb(abRows)}`);
      if (opts.record) {
        const repo = createRunRepository(HISTORY_DIR); // the reporter's own writable store
        repo.saveRun({
          run: {
            id: runId,
            suite: 'agents',
            pipeline: pipelineName(),
            startedAt: started,
            finishedAt: new Date().toISOString(),
            environment: model.label,
          },
          results,
        });
        repo.close();
        console.log(`\nRecorded as run ${runId} in the run history (suite "agents").`);
      }
      if (below) process.exitCode = 1;
    },
  );

/**
 * `aiqa agents eval automate`: the 20 labelled test cases through the whole pipeline (map, generate
 * and check, run and fix in Chromium, review), as `aiqa automate --generate --run` does for a person.
 * The judge is calibrated first, so its review scores count only if it tells a good spec from a poor
 * one. The gate is the roadmap's: 15 of the 20 ready to approve with no hand edits. Needs a model, a
 * browser and the demo sites, so it runs on the laptop's nightly, not in CI. Its folders are under
 * .aiqa/automate-eval/, apart from a person's own cases under .aiqa/automate/.
 */
async function automateEval(opts: { record?: boolean; budget?: string }): Promise<void> {
  const env = loadEnv();
  const model = chooseModel(env);
  if (!model.model)
    throw new Error(
      'The automate eval measures the model: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example).',
    );
  const budget = opts.budget === undefined ? undefined : Number(opts.budget);
  if (budget !== undefined && !(budget > 0))
    throw new InvalidArgumentError(`--budget takes a number of minutes above 0, not "${opts.budget}".`);
  const cases = AUTOMATE_EVAL_CASES.map((c) => readTestCases(c.text, { source: c.source })[0]!);
  const folders = saveTestCases(cases, path.join(REPO_ROOT, '.aiqa', 'automate-eval'));
  const log = new TokenCountingLog(new JsonlRunLog());
  const timeoutMs = env.AGENT_TIMEOUT_MS;
  // The spec judge is the judge model (AGENT_JUDGE_MODEL), as in `aiqa agents judge`: build 26
  // calibrated the agent model instead, which skipped criteria, so no review score counted.
  const judgeModel = chooseJudge(env);
  const calibration = await calibrateSpecJudge({ model: judgeModel, log, timeoutMs });
  console.log(
    calibration.trusted
      ? `Judge calibration: the good spec scored ${calibration.good}, the poor one ${calibration.poor}: trusted.`
      : `Judge calibration FAILED (good ${calibration.good ?? '-'}, poor ${calibration.poor ?? '-'}${calibration.reason ? `: ${calibration.reason}` : ''}): its scores will not count.`,
  );
  const targetList = targetNames.map((name) => ({ name, baseUrl: resolveTarget(name).baseUrl }));
  const started = new Date().toISOString();
  const began = Date.now();
  const outcomes: AutomateEvalOutcome[] = [];
  let longestCaseMin = 0;
  for (const [i, tc] of cases.entries()) {
    if (budget !== undefined && !timeForAnotherCase((Date.now() - began) / 60000, budget, longestCaseMin)) {
      outcomes.push({
        id: tc.id,
        stage: 'not started',
        runs: 0,
        minutes: 0,
        tokens: 0,
        reason: `The ${budget}-minute budget had no room left for another case.`,
      });
      continue;
    }
    log.reset();
    const caseBegan = Date.now();
    let outcome: Omit<AutomateEvalOutcome, 'minutes' | 'tokens'>;
    try {
      // `failed` sets the automate command's exit code; the eval judges by the stage instead.
      const { id, stage, runs, runStatus, score, scoredBy, reason } = await automateCase(tc, folders[i]!, {
        targetList,
        model,
        judge: judgeModel,
        run: true,
        log,
      });
      outcome = { id, stage, runs, runStatus, score, scoredBy, reason };
    } catch (error) {
      // One case that throws (a site down, a browser missing) must not hide the other nineteen.
      const message = (error as Error).message.split('\n')[0];
      console.log(`  Stopped with an error: ${message}`);
      outcome = { id: tc.id, stage: 'error', runs: 0, reason: `Stopped with an error: ${message}` };
    }
    longestCaseMin = Math.max(longestCaseMin, (Date.now() - caseBegan) / 60000);
    outcomes.push({
      ...outcome,
      minutes: Math.round((Date.now() - caseBegan) / 6000) / 10,
      tokens: log.tokens,
    });
  }
  const summary = summariseAutomateEval(outcomes, { judgeTrusted: calibration.trusted });
  console.log(`\n${formatAutomateEval(summary, outcomes)}`);
  console.log(`Each case's evidence pack: .aiqa/automate-eval/<id>/evidence.md`);
  if (opts.record) {
    const runId = randomUUID();
    const project = model.label;
    const results: ResultRecord[] = outcomes.map((o) => ({
      runId,
      testId: `automate:${o.id}`,
      retry: 0,
      title: `automate › ${o.id}`,
      file: 'agents/automate',
      project,
      status: o.stage === 'ready' ? 'passed' : o.stage === 'not started' ? 'skipped' : 'failed',
      durationMs: Math.round(o.minutes * 60000),
      errorMessage: o.stage === 'ready' ? undefined : `${o.stage}: ${o.reason}`,
      metrics: {
        runs: o.runs,
        tokens: o.tokens,
        ...(o.score === undefined ? {} : { review_score: o.score }),
      },
    }));
    results.push({
      runId,
      testId: 'automate:gate',
      retry: 0,
      title: 'automate › gate',
      file: 'agents/automate',
      project,
      status: summary.passed ? 'passed' : 'failed',
      durationMs: Date.now() - began,
      errorMessage: summary.passed
        ? undefined
        : `${summary.ready} of ${summary.total} ready, gate ${summary.gate}`,
      metrics: {
        ready: summary.ready,
        first_time_pass_pct: Math.round(summary.firstTimePass * 100),
        within_three_pct: Math.round(summary.withinThree * 100),
        ...(summary.meanScore === undefined ? {} : { review_score: summary.meanScore }),
        minutes_per_case: summary.minutesPerCase,
        tokens_per_case: summary.tokensPerCase,
      },
    });
    const repo = createRunRepository(HISTORY_DIR);
    repo.saveRun({
      run: {
        id: runId,
        suite: 'agents',
        pipeline: pipelineName(),
        startedAt: started,
        finishedAt: new Date().toISOString(),
        environment: model.label,
      },
      results,
    });
    repo.close();
    console.log(`\nRecorded as run ${runId} in the run history (suite "agents").`);
  }
  if (!summary.passed) process.exitCode = 1;
}

/**
 * `aiqa agents eval tasks`: the whole task, not one agent's label (Phase 11, Sprint A6). Twelve
 * labelled failures go through Triage (rules off, so the model and its tools do the work) and, for a
 * product verdict, the bug agent. Each task is scored on whether it ended right, how accurate its tool
 * calls were, and its steps, tokens and minutes. With --record the scores land in the run history as
 * suite "agents", which the web app's agents page charts.
 */
async function taskEval(opts: { record?: boolean }): Promise<void> {
  const env = loadEnv();
  const model = chooseModel(env);
  if (!model.model)
    throw new Error(
      'The task eval measures the model: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example).',
    );
  const log = new JsonlRunLog();
  const started = new Date().toISOString();
  const began = Date.now();
  const scores: TaskScore[] = [];
  console.log(`Task evals on ${model.label}: ${FAILURE_TO_BUG_TASKS.length} failures to bug reports…`);
  for (const task of FAILURE_TO_BUG_TASKS) {
    try {
      const run = await runFailureToBugTask(task, { model, log, timeoutMs: env.AGENT_TIMEOUT_MS });
      scores.push(scoreTask(task, run));
    } catch (error) {
      // One task that throws must not hide the other eleven; it counts as not done.
      const message = (error as Error).message.split('\n')[0];
      scores.push({
        id: task.id,
        success: false,
        toolAccuracy: 0,
        toolCalls: 0,
        steps: 0,
        tokens: 0,
        minutes: 0,
        source: 'none',
        reason: `Stopped with an error: ${message}`,
      });
    }
    const last = scores.at(-1)!;
    console.log(`  ${last.success ? 'done' : 'MISS'}  ${task.id.padEnd(22)} ${last.reason}`);
  }
  const summary = summariseTaskEval(scores);
  console.log(`\n${formatTaskEval(summary, scores)}`);
  if (opts.record) {
    const runId = randomUUID();
    const project = model.label;
    const results: ResultRecord[] = scores.map((s) => ({
      runId,
      testId: `task:${s.id}`,
      retry: 0,
      title: `task › ${s.id}`,
      file: 'agents/tasks',
      project,
      status: s.success ? 'passed' : 'failed',
      durationMs: Math.round(s.minutes * 60000),
      errorMessage: s.success ? undefined : s.reason,
      metrics: {
        tool_accuracy_pct: Math.round(s.toolAccuracy * 100),
        tool_calls: s.toolCalls,
        steps: s.steps,
        tokens: s.tokens,
      },
    }));
    results.push({
      runId,
      testId: 'task:summary',
      retry: 0,
      title: 'task › summary',
      file: 'agents/tasks',
      project,
      status: summary.passed ? 'passed' : 'failed',
      durationMs: Date.now() - began,
      errorMessage: summary.passed
        ? undefined
        : `${summary.succeeded} of ${summary.total} ended right, gate ${Math.round(summary.gate * 100)}%`,
      metrics: {
        success_pct: Math.round(summary.successRate * 100),
        tool_accuracy_pct: Math.round(summary.toolAccuracy * 100),
        steps_per_task: summary.stepsPerTask,
        tokens_per_task: summary.tokensPerTask,
        minutes_per_task: summary.minutesPerTask,
      },
    });
    const repo = createRunRepository(HISTORY_DIR);
    repo.saveRun({
      run: {
        id: runId,
        suite: 'agents',
        pipeline: pipelineName(),
        startedAt: started,
        finishedAt: new Date().toISOString(),
        environment: model.label,
      },
      results,
    });
    repo.close();
    console.log(`\nRecorded as run ${runId} in the run history (suite "agents").`);
  }
  if (!summary.passed) process.exitCode = 1;
}

/**
 * `aiqa agents eval kit`: every skill and prompt in ai-kit/ against its fixture. --check scores the
 * golden answers offline; otherwise the configured model answers. Recorded as suite "kit-evals", one
 * result per eval named with the skill's or prompt's version, so a score can be traced to a version.
 */
async function kitEval(opts: {
  record?: boolean;
  check?: boolean;
  skill?: string;
  minPass?: string;
}): Promise<void> {
  const env = loadEnv();
  const started = new Date().toISOString();
  let label = 'golden';
  let results;
  if (opts.check) results = await checkKit({ only: opts.skill });
  else {
    const model = chooseModel(env);
    if (!model.model)
      throw new Error(
        'Kit evals with a model need one: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example), or pass --check.',
      );
    label = model.label;
    console.log(`Kit evals on ${model.label}: running…`);
    results = await runKitEvals({
      model,
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
      only: opts.skill,
    });
  }
  if (opts.skill && !results.length) throw new Error(`No skill or prompt called ${opts.skill}.`);
  console.log(formatKitEval(results, opts.check ? 'check' : 'model'));
  if (opts.record) {
    const runId = randomUUID();
    const repo = createRunRepository(HISTORY_DIR);
    repo.saveRun({
      run: {
        id: runId,
        suite: 'kit-evals',
        pipeline: pipelineName(),
        startedAt: started,
        finishedAt: new Date().toISOString(),
        environment: label,
      },
      results: results.map((r): ResultRecord => ({
        runId,
        testId: `kit:${r.kind}:${r.name}@${r.version}`,
        retry: 0,
        title: `${r.kind} › ${r.name} (v${r.version})`,
        file: `ai-kit/${r.kind}s/${r.name}`,
        project: label,
        status: r.passed ? 'passed' : 'failed',
        durationMs: 0,
        errorMessage: r.passed
          ? undefined
          : [r.reason, r.score?.missed.length ? `missed ${r.score.missed.join(', ')}` : '', ...r.problems]
              .filter(Boolean)
              .join('; '),
        metrics: r.score ? { recall_pct: Math.round(r.score.recall * 1000) / 10 } : undefined,
      })),
    });
    repo.close();
    console.log(`\nRecorded as run ${runId} in the run history (suite "kit-evals").`);
  }
  const minPass = opts.check ? 100 : Number(opts.minPass ?? 100);
  if (!kitEvalPassed(results, minPass)) {
    if (minPass < 100) console.log(`\nFewer than ${minPass}% of the kit evals passed.`);
    process.exitCode = 1;
  }
}

agents
  .command('judge')
  .description("score agents' writing with a judge model against a rubric (exit code 1 below a gate)")
  .argument('<agent>', `one of: all, ${QUALITY_EVALS.map((q) => q.agent).join(', ')}`)
  .option('--record', 'save the scores to the run history as suite "agents-quality"')
  .option(
    '--fast',
    'the fast judge: thinking off and a shorter prompt, timed against the 20-minute goal; counts once its calibration holds',
  )
  .action(async (which: string, opts: { record?: boolean; fast?: boolean }) => {
    const env = loadEnv();
    const model = chooseModel(env);
    const judgeModel = chooseJudge(opts.fast ? { ...env, AGENT_JUDGE_THINK: false } : env);
    const judgingStarted = Date.now();
    let trustedRubrics = 0;
    if (!model.model || !judgeModel.model)
      throw new Error(
        'Quality evals need a model: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example).',
      );
    const picked = which === 'all' ? QUALITY_EVALS : QUALITY_EVALS.filter((q) => q.agent === which);
    if (!picked.length) throw new Error(`No quality eval for ${which}.`);
    console.log(
      `Agents on ${model.label}, judged by ${judgeModel.label}${opts.fast ? ' (fast judge)' : ''}.`,
    );
    if (judgeModel.label === model.label)
      console.log('  (the same model judges its own writing; AGENT_JUDGE_MODEL picks another)');
    const log = new JsonlRunLog();
    const started = new Date().toISOString();
    const runId = randomUUID();
    const results: ResultRecord[] = [];
    let failed = 0;
    for (const q of picked) {
      const began = Date.now();
      console.log(`\n${q.agent} (${q.measures}): running…`);
      const report = await runQualityEval(q, {
        model,
        judge: judgeModel,
        log,
        timeoutMs: env.AGENT_TIMEOUT_MS,
        fast: opts.fast,
      });
      console.log(formatQuality(report));
      if (!report.passed) failed++;
      if (report.judgeTrusted) trustedRubrics++;
      for (const c of report.cases)
        results.push({
          runId,
          testId: `${q.agent}:${c.id}`,
          retry: 0,
          title: `${q.agent} › ${c.id}`,
          file: `agents-quality/${q.agent}`,
          project: model.label,
          status: (c.judgement.mean ?? 1) >= q.gate ? 'passed' : 'failed',
          durationMs: 0,
          errorMessage:
            c.judgement.mean === undefined
              ? `not judged: ${c.judgement.reason ?? c.reason ?? 'unknown'}`
              : (c.judgement.mean ?? 1) < q.gate
                ? c.judgement.scores
                    .filter((s) => s.score <= 3)
                    .map((s) => `${s.criterion} ${s.score}: ${s.reason}`)
                    .join('; ')
                : undefined,
          metrics: c.judgement.mean === undefined ? undefined : { quality_score: c.judgement.mean },
        });
      results.push({
        runId,
        testId: `${q.agent}:gate`,
        retry: 0,
        title: `${q.agent} › quality gate`,
        file: `agents-quality/${q.agent}`,
        project: model.label,
        status: report.passed ? 'passed' : 'failed',
        durationMs: Date.now() - began,
        errorMessage: report.judgeTrusted
          ? undefined
          : 'the judge did not tell the good sample from the poor one',
        metrics: {
          quality_score: report.mean ?? 1,
          judge_good_sample: report.calibration.good ?? 0,
          judge_poor_sample: report.calibration.poor ?? 0,
          minutes: Math.round(((Date.now() - began) / 60000) * 10) / 10,
        },
      });
    }
    const minutes = (Date.now() - judgingStarted) / 60000;
    console.log(
      `\n${formatJudgeTiming({ minutes, trusted: trustedRubrics, rubrics: picked.length, fast: Boolean(opts.fast) })}`,
    );
    if (opts.record) {
      const repo = createRunRepository(HISTORY_DIR);
      repo.saveRun({
        run: {
          id: runId,
          suite: 'agents-quality',
          pipeline: pipelineName(),
          startedAt: started,
          finishedAt: new Date().toISOString(),
          environment: `${model.label}, judged by ${judgeModel.label}${opts.fast ? ' (fast judge)' : ''}`,
        },
        results,
      });
      repo.close();
      console.log(`\nRecorded as run ${runId} in the run history (suite "agents-quality").`);
    }
    if (failed) process.exitCode = 1;
  });

agents
  .command('flaky')
  .description('find flaky tests in the history, rerun them, and say the likely cause and fix')
  .option('--suite <suite>', "which suite's history", 'ui')
  .option('--rerun <n>', 'rerun each candidate n times (0 = history only)', (v) => Number(v), 5)
  .option('--limit <n>', 'at most this many tests', positiveInt, 5)
  .option(
    '--quarantine',
    'add the confirmed flaky tests (passed and failed in the reruns) to quarantine.json',
  )
  .action(async (opts: { suite: string; rerun: number; limit: number; quarantine?: boolean }) => {
    const env = loadEnv();
    const runs = loadRuns().filter((r) => r.run.suite === opts.suite);
    const findings = await huntFlaky(runs, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
      limit: opts.limit,
      rerun:
        opts.rerun > 0
          ? async (t) => {
              console.log(`rerunning "${t.title}" ${opts.rerun} times…`);
              return rerunTest(path.resolve(FRAMEWORK, '..'), opts.suite, t.title, opts.rerun);
            }
          : undefined,
    });
    if (!findings.length) return console.log(`No flaky tests in the last runs of "${opts.suite}".`);
    for (const f of findings) {
      console.log(
        `\n${f.verdict.toUpperCase().padEnd(10)} ${f.test.title}  (cause: ${f.diagnosis.cause}, ${f.diagnosis.source})`,
      );
      console.log(`  ${f.diagnosis.explanation}\n  fix: ${f.diagnosis.fix}`);
    }
    if (opts.quarantine) {
      const tests = readQuarantine();
      const added = quarantineFromFindings(findings, tests, { suite: opts.suite });
      if (added.length) writeQuarantine([...tests, ...added]);
      console.log(
        added.length
          ? `\nQuarantined ${added.length}: ${added.map((t) => t.title).join('; ')}. Commit quarantine.json.`
          : '\nNothing new to quarantine (only confirmed flaky tests are, and only once).',
      );
    }
  });

agents
  .command('data')
  .description('edge-case records for an entity: model proposals that pass the schema, builders for the rest')
  .addArgument(new Argument('<entity>', 'entity').choices(['product', 'customer']))
  .action(async (entity: 'product' | 'customer') => {
    const env = loadEnv();
    const result = await edgeCaseData(entity, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    console.log(JSON.stringify(result.records, null, 2));
    console.error(
      `\n${result.modelProposed} proposed by the model, ${result.rejected.length} rejected by the schema, ${result.records.filter((r) => r.source === 'builder').length} built by code for edges the model missed.`,
    );
    for (const r of result.rejected) console.error(`  rejected: ${r.problem}`);
  });

agents
  .command('a11y')
  .description('scan a page with axe and rank the findings by what users cannot do')
  .addOption(new Option('--target <target>', 'demo target').choices(targetNames).default('saucedemo'))
  .option('--path <path>', 'path relative to the target base URL', '/')
  .option('--logged-in', 'open the page with the saved SauceDemo session')
  .action(async (opts: { target: string; path: string; loggedIn?: boolean }) => {
    const env = loadEnv();
    const url = new URL(opts.path, targetUrl(opts.target as TargetName)).toString();
    const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
    let findings;
    try {
      const page = await browser.newPage({ storageState: opts.loggedIn ? SAUCE_SESSION : undefined });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
        .analyze();
      findings = results.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? 'unknown',
        help: v.help,
        nodes: v.nodes.length,
        page: url,
      }));
    } finally {
      await browser.close();
    }
    if (!findings.length) return console.log(`axe found nothing on ${url}.`);
    const ranked = await rankA11yFindings(findings, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    for (const r of ranked)
      console.log(
        `${r.priority.padEnd(9)} ${r.id} (${r.impact}, ${r.nodes} element${r.nodes === 1 ? '' : 's'}, ${r.source})\n          ${r.userImpact}`,
      );
  });

agents
  .command('report')
  .description(
    'a short summary of the latest run of a suite for a person; every number checked against the history',
  )
  .option('--suite <suite>', 'suite', 'ui')
  .action(async (opts: { suite: string }) => {
    const env = loadEnv();
    const runs = loadRuns();
    const latest = runs
      .filter((r) => r.run.suite === opts.suite)
      .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt))
      .at(-1);
    const labels: Record<string, string> = {};
    if (latest)
      for (const ctx of buildTriageContexts(runs, latest.run.id))
        labels[ctx.testId] = (await triage(ctx)).label;
    const facts = runFacts(runs, opts.suite, labels);
    if (!facts) return console.log(`No recorded "${opts.suite}" run.`);
    const report = await reportRun(facts, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    console.log(report.markdown);
    if (report.reason) console.error(`\n(template used: ${report.reason})`);
  });

agents
  .command('requirement')
  .description(
    "a story's testable conditions, its gaps with one question each, and what in the repository covers each condition",
  )
  .requiredOption('--story <file>', 'the story: Gherkin, Markdown or plain text, inside the repository')
  .action(async (opts: { story: string }) => {
    const env = loadEnv();
    const story = fs.readFileSync(insideDir(REPO_ROOT, opts.story), 'utf8');
    // The search runs only with RAG on and an index built; without it coverage is reported as unknown.
    const found = env.RAG_ENABLED ? knowledgeRetriever(env) : undefined;
    const report = await analyseStory(story, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
      ...(found?.retriever ? { retriever: found.retriever } : {}),
    });
    console.log(renderRequirement(report));
    if (report.reason) console.error(`\n(rule-written questions: ${report.reason})`);
    if (env.RAG_ENABLED && !found?.retriever) console.error(`(no search: ${found?.reason ?? 'no index'})`);
  });

agents
  .command('testcases')
  .description(
    'test cases from a story: one per acceptance condition and one per number limit, in the shape `aiqa automate` reads',
  )
  .argument('<story>', 'the story: Gherkin, Markdown or plain text, inside the repository')
  .option('--out <file>', 'write the cases there (inside the repository), for `pnpm aiqa automate <file>`')
  .option('--json', 'print the checked test cases as JSON')
  .action(async (storyFile: string, opts: { out?: string; json?: boolean }) => {
    const env = loadEnv();
    const story = fs.readFileSync(insideDir(REPO_ROOT, storyFile), 'utf8');
    const result = await storyTestCases(story, {
      source: path.relative(REPO_ROOT, insideDir(REPO_ROOT, storyFile)).split(path.sep).join('/'),
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    const text = renderPlainTestCases(result.cases);
    if (opts.out) {
      const out = insideDir(REPO_ROOT, opts.out);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text);
    }
    console.log(opts.json ? JSON.stringify(result, null, 2) : formatStoryTestCases(result, text, opts.out));
    if (result.reason) console.error(`\n(rule-written cases: ${result.reason})`);
  });

agents
  .command('sql')
  .description(
    'SELECT queries that check what a data test writes to Postgres; anything but one plain SELECT is refused',
  )
  .argument('<spec>', 'the data test, inside the repository')
  .option('--schema <file>', "the tables' CREATE TABLE statements", 'apps/order-service/src/schema.ts')
  .option('--json', 'print the checks as JSON, for runSqlCheck in a data suite')
  .action(async (specFile: string, opts: { schema: string; json?: boolean }) => {
    const env = loadEnv();
    const file = insideDir(REPO_ROOT, specFile);
    const schema = ddlOf(fs.readFileSync(insideDir(REPO_ROOT, opts.schema), 'utf8'));
    if (!schema) throw new Error(`${opts.schema} has no CREATE TABLE statement.`);
    const report = await proposeSqlChecks(fs.readFileSync(file, 'utf8'), schema, {
      file: path.relative(REPO_ROOT, file).split(path.sep).join('/'),
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    console.log(opts.json ? JSON.stringify(report, null, 2) : formatSqlChecks(report));
  });

agents
  .command('quality-trend')
  .description(
    "each agent's judged score over the last nights, with its gate; a drop of more than 0.5 since the night before is flagged",
  )
  .option('--max-drop <points>', 'how far a score may fall since the night before', Number, 0.5)
  .option('--strict', 'exit with code 1 on a drop (the nightlies mark the build unstable)')
  .action((opts: { maxDrop: number; strict?: boolean }) => {
    if (!Number.isFinite(opts.maxDrop) || opts.maxDrop < 0)
      throw new ConfigError('--max-drop takes a number, 0 or more.');
    const trends = qualityTrends(loadRuns());
    console.log(formatQualityTrend(trends, opts.maxDrop));
    if (opts.strict && qualityDrops(trends, opts.maxDrop).length) process.exitCode = 1;
  });

agents
  .command('compare-models')
  .description(
    'the labelled agent evals on two models side by side, in one Markdown report (needs both models)',
  )
  .argument('<a>', 'the first model, as provider:model (ollama:qwen2.5-coder:7b)')
  .argument('<b>', 'the second model (ollama:qwen3:8b, openai:gpt-6-luna)')
  .option('--agents <names>', 'only these evals, comma separated (triage,flaky)')
  .option('--out <file>', 'write the report there, inside the repository', 'reports/compare-models.md')
  .action(async (a: string, b: string, opts: { agents?: string; out: string }) => {
    const env = loadEnv();
    const first = chooseModel(modelEnv(a, env));
    const second = chooseModel(modelEnv(b, env));
    const wanted = opts.agents
      ?.split(',')
      .map((n) => n.trim())
      .filter(Boolean);
    const unknown = wanted?.filter((n) => !AGENT_EVALS.some((e) => e.agent === n)) ?? [];
    if (unknown.length) throw new ConfigError(`No eval for ${unknown.join(', ')}.`);
    let evals = AGENT_EVALS.filter((e) => !wanted || wanted.includes(e.agent));
    let openApi: unknown;
    if (evals.some((e) => e.agent === 'api-tester')) {
      try {
        openApi = await (
          await fetch(`${process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088'}/openapi.json`)
        ).json();
      } catch {
        console.log('api-tester: skipped, the order service is not running ("pnpm stack:up").');
        evals = evals.filter((e) => e.agent !== 'api-tester');
      }
    }
    const rows = await compareModels(
      evals,
      first,
      second,
      { log: new JsonlRunLog(), timeoutMs: env.AGENT_TIMEOUT_MS, openApi },
      (line) => console.log(line),
    );
    const report = formatModelComparison(rows, first.label, second.label);
    const out = insideDir(REPO_ROOT, opts.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${report}\n`);
    console.log(`\n${report}\n\nWritten to ${path.relative(REPO_ROOT, out)}.`);
  });

agents
  .command('cost')
  .description(
    "one day's tokens by agent from the run log, and what they would cost on each hosted model of the price list",
  )
  .option('--day <YYYY-MM-DD>', 'the UTC day to show; the latest day with tokens by default')
  .action((opts: { day?: string }) => {
    if (opts.day && !/^\d{4}-\d{2}-\d{2}$/.test(opts.day))
      throw new ConfigError('--day takes a date such as 2026-12-20.');
    const days = tokenUsage(new JsonlRunLog().read(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
    const day = opts.day ? days.find((d) => d.day === opts.day) : days.at(-1);
    if (opts.day && !day) return console.log(`No model calls with tokens on ${opts.day}.`);
    console.log(formatCost(day));
  });

agents
  .command('prompt-regression')
  .description(
    "each agent's score on its current prompt version against the last score of the version before, from the run history",
  )
  .option('--suite <name>', 'the suite the evals are recorded in', 'agents')
  .option('--max-drop <points>', 'points a new version may lose before it counts as a regression', Number, 5)
  .option('--strict', 'exit with code 1 when a prompt regressed (the nightly, once PROMPT_REGRESSION=true)')
  .option('--out <file>', 'also write the table to this file, inside the repository')
  .action((opts: { suite: string; maxDrop: number; strict?: boolean; out?: string }) => {
    if (!Number.isFinite(opts.maxDrop) || opts.maxDrop < 0)
      throw new ConfigError('--max-drop takes a number of points, 0 or more.');
    const rows = promptRegression(promptScores(loadRuns(), opts.suite), opts.maxDrop);
    const table = formatPromptRegression(rows, opts.maxDrop);
    console.log(table);
    if (opts.out) {
      const out = insideDir(REPO_ROOT, opts.out);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, `${table}\n`);
    }
    if (opts.strict && rows.some((r) => r.verdict === 'regressed')) process.exitCode = 1;
  });

agents
  .command('execute')
  .description(
    'what to run for a change, riskiest first with a reason each; --run runs it and hands each failure to Triage',
  )
  .option('--base <ref>', 'compare with this branch or commit', 'origin/main')
  .option('--files <paths...>', 'these changed files instead of asking git (repository-relative)')
  .option('--budget <minutes>', 'stop adding specs past this estimated time', Number)
  .option('--run', 'run the plan now, high risk first, and triage the failures')
  .option('--stop-on-failure', 'with --run: stop after the first risk level that has a failure')
  .action(
    async (opts: {
      base: string;
      files?: string[];
      budget?: number;
      run?: boolean;
      stopOnFailure?: boolean;
    }) => {
      const env = loadEnv();
      const root = path.resolve(FRAMEWORK, '..', '..');
      const change = opts.files ? { files: opts.files, diff: '' } : changedFiles(root, opts.base);
      const call = { model: chooseModel(env), log: new JsonlRunLog(), timeoutMs: env.AGENT_TIMEOUT_MS };
      const selection = await selectTests(change.files, {
        root,
        graph: buildImportGraph(root),
        impact: readImpactMap(root),
        history: specHistory(loadRuns(undefined, 200)),
        budgetMs: opts.budget !== undefined ? opts.budget * 60_000 : undefined,
        diff: change.diff,
        ...call,
      });
      const plan = await planExecution(selection, { diff: change.diff, ...call });
      console.log(renderExecutionPlan(plan));
      if (plan.reason) console.error(`\n(risk from the rules: ${plan.reason})`);
      if (!opts.run || plan.everything || !plan.targets.length) return;
      const result = await executePlan(plan, {
        runner: playwrightRunner(root, () => loadRuns(undefined, 50)),
        triageFailure: defaultTriage(call),
        stopOnFailure: opts.stopOnFailure,
      });
      console.log(`\n${renderExecution(result)}`);
      if (result.totals.failed) process.exitCode = 1;
    },
  );

agents
  .command('api-tests')
  .description('write API cases for the order service from its OpenAPI document into the data suite')
  .option('--run', 'run the written spec against the stack afterwards')
  .action(async (opts: { run?: boolean }) => {
    const env = loadEnv();
    const base = process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088';
    const document = await (await fetch(`${base}/openapi.json`)).json();
    const plan = await planApiTests(document, {
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    const dataFramework = path.resolve(FRAMEWORK, '..', 'data-framework');
    const file = path.join(dataFramework, 'tests', 'generated', 'order-service-api.spec.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, renderApiSpec(plan.cases, 'Order service API, generated'));
    console.log(
      `wrote packages/data-framework/tests/generated/order-service-api.spec.ts: ${plan.cases.length} cases (${plan.cases.filter((c) => c.source === 'model').length} from the model, ${plan.cases.filter((c) => c.source === 'rules').length} added by code)`,
    );
    for (const r of plan.rejected) console.log(`  rejected "${r.case.name}": ${r.problem}`);
    if (opts.run) {
      const playwright = require.resolve('@playwright/test/cli', { paths: [dataFramework] });
      const run = spawnSync(
        process.execPath,
        [playwright, 'test', 'tests/generated/order-service-api.spec.ts', '--reporter=line'],
        { cwd: dataFramework, stdio: 'inherit' },
      );
      process.exitCode = run.status ?? 1;
    }
  });

agents
  .command('plan')
  .description('write a test plan for one page from its accessibility tree (needs a model)')
  .argument('<name>', 'plan name, e.g. "inventory" -> specs/inventory.plan.md')
  .addOption(new Option('--target <target>', 'demo target').choices(targetNames).default('saucedemo'))
  .option('--path <path>', 'path relative to the target base URL', '/')
  .option(
    '--logged-in',
    'open the page with the SauceDemo session the UI suite saves (run pnpm test:ui once first)',
  )
  .option('--focus <text>', 'what the plan should concentrate on')
  .action(
    async (name: string, opts: { target: string; path: string; loggedIn?: boolean; focus?: string }) => {
      const url = new URL(opts.path, targetUrl(opts.target as TargetName)).toString();
      if (opts.loggedIn && !fs.existsSync(SAUCE_SESSION)) {
        throw new Error(
          `No saved session at ${SAUCE_SESSION}. Run "pnpm test:ui --project=auth" once first.`,
        );
      }
      console.log(`Reading the accessibility tree of ${url}…`);
      const snapshot = await ariaSnapshotOf(url, opts.loggedIn ? SAUCE_SESSION : undefined);
      const model = chooseModel(loadEnv());
      console.log(`Asking ${model.label} for a plan (a local model on CPU takes a few minutes)…`);
      const result = await planPage(
        { name, url, snapshot, focus: opts.focus, seed: 'tests/seed.spec.ts' },
        {
          model,
          log: new JsonlRunLog(),
          timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
          retriever: agentRetriever('planner', loadEnv()),
        },
      );
      if (!result.markdown) throw new Error(result.reason);
      const file = path.join(FRAMEWORK, 'specs', `${slug(name)}.plan.md`);
      fs.writeFileSync(file, result.markdown);
      console.log(
        `wrote packages/playwright-framework/specs/${path.basename(file)} (${result.plan!.scenarios.length} scenarios)`,
      );
      console.log(`Next: review it, then "pnpm aiqa agents generate specs/${path.basename(file)}".`);
    },
  );

agents
  .command('generate')
  .description("write specs for a plan's scenarios; each must lint clean and pass N runs in a row")
  .argument('<plan>', 'plan file, relative to packages/playwright-framework, e.g. specs/inventory.plan.md')
  .option('--scenario <n>', 'only this scenario number', positiveInt)
  .option('--runs <n>', 'runs in a row a spec must pass', positiveInt, 3)
  .action(async (planFile: string, opts: { scenario?: number; runs: number }) => {
    const plan = parsePlan(fs.readFileSync(insideDir(FRAMEWORK, planFile), 'utf8'));
    const model = chooseModel(loadEnv());
    if (!model.model) throw new Error('The generator needs a model: set AI_ENABLED=true or AGENT_PROVIDER.');
    const url = /^Page: (\S+)/m.exec(fs.readFileSync(insideDir(FRAMEWORK, planFile), 'utf8'))?.[1] ?? '';
    const examples = [
      'tests/seed.spec.ts',
      'tests/journeys/checkout.spec.ts',
      'src/pages/saucedemo/inventory.page.ts',
    ].map((p) => ({
      path: p,
      code: fs.readFileSync(path.join(FRAMEWORK, p), 'utf8'),
    }));
    const chosen = plan.scenarios
      .map((scenario, i) => ({ scenario, n: i + 1 }))
      .filter(({ n }) => !opts.scenario || n === opts.scenario);
    for (const { scenario, n } of chosen) {
      const file = `tests/generated/${slug(scenario.title)}.spec.ts`;
      console.log(`\nScenario ${n}: ${scenario.title}`);
      const result = await generateSpec(
        { scenario, file, examples, url },
        specCheck(FRAMEWORK, file, opts.runs),
        {
          model,
          log: new JsonlRunLog(),
          timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
          retriever: agentRetriever('generator', loadEnv()),
        },
      );
      if (result.status === 'passed') {
        console.log(
          `  PASSED ${opts.runs} runs in a row after ${result.attempts} attempt(s): packages/playwright-framework/${file}`,
        );
      } else {
        // A failing spec does not stay in the suite: it is kept for review outside the test folders.
        const rejected = path.join(FRAMEWORK_STATE, 'agents', 'rejected', path.basename(file));
        fs.mkdirSync(path.dirname(rejected), { recursive: true });
        if (result.code) fs.writeFileSync(rejected, result.code);
        fs.rmSync(insideDir(FRAMEWORK, file), { force: true });
        console.log(
          `  FAILED after ${result.attempts} attempt(s); kept for review at ${path.relative(process.cwd(), rejected)}`,
        );
        console.log(
          (result.errors ?? '')
            .split('\n')
            .slice(0, 12)
            .map((l) => `    ${l}`)
            .join('\n'),
        );
        process.exitCode = 1;
      }
    }
  });

const newProject = program.commands.find((c) => c.name() === 'new');
newProject
  ?.command('project')
  .description('start a standalone Playwright project from a template (ui, api or both)')
  .argument('<name>', 'npm package name, also the folder name, e.g. "checkout-tests"')
  .addOption(new Option('--kind <kind>', 'which suites').choices([...PROJECT_KINDS]).default('both'))
  .option('--dir <dir>', 'where to create it (default: ./<name>)')
  .option('--force', 'write into a folder that is not empty')
  .action((name: string, opts: { kind: ProjectKind; dir?: string; force?: boolean }) => {
    const dir = path.resolve(opts.dir ?? name);
    const files = renderProject({ name, kind: opts.kind });
    writeProject(dir, files, { force: opts.force });
    console.log(`Created ${opts.kind} project "${name}" in ${dir} (${files.length} files).\n`);
    console.log(`  cd ${path.relative(process.cwd(), dir) || '.'}`);
    console.log('  npm install');
    console.log('  npx playwright install chromium');
    console.log('  npm test');
  });

program
  .command('init')
  .description(
    'start a test project by answering a few questions (what is tested, where, which CI, agents); every answer is a flag too',
  )
  .argument('<name>', 'npm package name, also the folder name, e.g. "checkout-tests"')
  .addOption(new Option('--type <type>', 'what the tests check').choices([...INIT_TYPES]))
  .option('--ui-url <url>', 'where the web app is (web, mobile, mixed)')
  .option('--api-url <url>', 'where the API is (api, mixed)')
  .addOption(new Option('--ci <system>', 'which CI system runs them').choices([...CI_SYSTEMS]))
  .option('--agents', "let the platform's agents read its results: JSON report and product name")
  .option('--no-agents', 'leave the agents out')
  .option('--yes', 'take the default for every answer not given as a flag, and ask nothing')
  .option('--dir <dir>', 'where to create it (default: ./<name>)')
  .option('--force', 'write into a folder that is not empty')
  .action(async (name: string, opts: InitFlags & { dir?: string; force?: boolean }) => {
    const terminal = terminalAsk();
    try {
      const answers = await initAnswers(name, opts, terminal.ask);
      const dir = path.resolve(opts.dir ?? name);
      const files = renderInit(answers);
      writeProject(dir, files, { force: opts.force });
      console.log(initSummary(answers, dir, files.length));
    } finally {
      terminal.close();
    }
  });

agents
  .command('heal-review')
  .description('turn healed locators into reviewable patches with a pull-request description')
  .option('--apply', 'ask, patch by patch, whether to write it')
  .option('--branch', 'with --apply: commit the written patches on a new local heal/* branch (you push it)')
  .option('--package <name>', 'whose heals: ui (page objects) or mobile (screen objects)', 'ui')
  .action(async (opts: { apply?: boolean; branch?: boolean; package: string }) => {
    if (opts.package !== 'ui' && opts.package !== 'mobile')
      throw new Error(`--package must be ui or mobile, not "${opts.package}"`);
    const framework =
      opts.package === 'mobile' ? path.resolve(FRAMEWORK, '..', 'mobile-framework') : FRAMEWORK;
    const root = path.resolve(framework, '..', '..');
    const packagePath = path.relative(root, framework);
    if (opts.branch) {
      if (!opts.apply) throw new Error('--branch needs --apply: only written patches can be committed.');
      // Checked before anything is written, so the branch holds the heal fixes and nothing else.
      const dirty = changedTrackedFiles(root).filter((f) => f.startsWith(packagePath.replaceAll('\\', '/')));
      if (dirty.length)
        throw new Error(
          `Commit or stash these changes first, so the heal branch holds only heal fixes:\n  ${dirty.join('\n  ')}`,
        );
    }
    const repo = createHealRepository(path.join(framework, '.aiqa'));
    const events = repo.listEvents();
    repo.close();
    const reviews = await reviewHeals(events, {
      root: framework,
      sources: readPatchableSources(framework),
      model: chooseModel(loadEnv()),
      retriever: agentRetriever('healing-review', loadEnv()),
      apply: opts.apply,
      approve: async (call) => {
        const input = call.input as { diff: string };
        console.log(`\n${input.diff}`);
        return askOnTerminal('Write this patch?');
      },
      log: new JsonlRunLog(),
      timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
      memory: new JsonlDecisionStore(),
      reviewer: reviewer(),
    });
    console.log(formatHealingReviews(reviews));
    const written = writeHealPatches(reviews, path.join(root, '.aiqa', 'heal-patches'), packagePath);
    if (written.length)
      console.log(`\nPatches and descriptions: ${path.join('.aiqa', 'heal-patches')} (${written.length})`);
    if (opts.branch) {
      const applied = reviews.filter((r) => r.status === 'applied');
      if (!applied.length) return console.log('No patch was approved, so no branch was made.');
      const branch = commitHealBranch(root, applied, packagePath);
      console.log(
        `\nCommitted on ${branch}. Review it, then: git push -u origin ${branch}  (and open the pull request with the .md text).\nBack to where you were: git switch -`,
      );
    }
  });

agents
  .command('review')
  .description(
    "review changed specs and page objects against CONTRIBUTING's coding standards (exit code 1 on a must-fix)",
  )
  .option('--base <ref>', 'review the files changed since this branch or commit', 'origin/main')
  .option('--files <paths...>', 'review these files instead (repository-relative)')
  .option('--staged', 'review only what is staged for the next commit, as staged (git add)')
  .option('--no-model', 'rules only, even when a model is configured')
  .option('--markdown <file>', 'also write the review as Markdown, for a pull-request comment')
  .action(
    async (opts: { base: string; files?: string[]; staged?: boolean; model: boolean; markdown?: string }) => {
      const root = path.resolve(FRAMEWORK, '..', '..');
      const staged = opts.staged ? stagedFiles(root) : undefined;
      const files = (opts.files ?? staged?.files ?? changedFiles(root, opts.base).files)
        .map((f) => f.replaceAll('\\', '/'))
        .filter(
          (f) =>
            fileKind(f) !== 'other' &&
            (staged ? staged.files.includes(f) : fs.existsSync(path.join(root, f))),
        );
      if (!files.length)
        return console.log(`No ${staged ? 'staged' : 'changed'} specs or page objects to review.`);
      const model = opts.model ? chooseModel(loadEnv()) : undefined;
      const log = new JsonlRunLog();
      const reviews = [];
      for (const file of files)
        reviews.push(
          await reviewSpec(
            file,
            staged ? staged.content(file) : fs.readFileSync(path.join(root, file), 'utf8'),
            {
              model,
              log,
              timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
            },
          ),
        );
      const markdown = formatReviewMarkdown(reviews);
      console.log(markdown.replace(/\*\*/g, '').replace(/^### /m, ''));
      const notes = reviews.filter((r) => r.modelNote).map((r) => `  ${r.file}: ${r.modelNote}`);
      if (notes.length && model?.model) console.log(`\nModel notes:\n${notes.join('\n')}`);
      if (opts.markdown) {
        fs.mkdirSync(path.dirname(path.resolve(opts.markdown)), { recursive: true });
        fs.writeFileSync(path.resolve(opts.markdown), markdown);
      }
      if (reviews.some((r) => r.findings.some((f) => f.severity === 'must'))) process.exitCode = 1;
    },
  );

// Who is deciding, for the decision record: the git user, else the OS user.
function reviewer(): string {
  const git = spawnSync('git', ['config', 'user.name'], { encoding: 'utf8' }).stdout?.trim();
  return git || process.env.USERNAME || process.env.USER || 'reviewer';
}

const feedback = agents
  .command('feedback')
  .description("record a person's decision, so the agents answer the same way next time");

feedback
  .command('triage')
  .description('the real label of a failed test; triage answers from it next time this failure comes back')
  .argument('<test-id>', 'the id `aiqa agents triage` prints under each test')
  .addArgument(new Argument('<label>', 'what it really was').choices([...TRIAGE_LABELS]))
  .option('--run <id>', 'the run the failure is in (default: the latest run of the suite that has it)')
  .option('--note <text>', 'why, in a sentence: shown with the verdict and to the model')
  .action((testId: string, label: TriageLabel, opts: { run?: string; note?: string }) => {
    const runs = loadRuns()
      .filter((r) => !opts.run || r.run.id === opts.run)
      .sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
    const failure = runs
      .flatMap((r) => r.results)
      .filter((r) => r.testId === testId && r.errorMessage)
      .at(-1);
    if (!failure)
      throw new Error(`No recorded failure of test ${testId}${opts.run ? ` in run ${opts.run}` : ''}.`);
    const said = new JsonlRunLog()
      .read(500)
      .find((r) => r.agent === 'triage' && (r.input as { testId?: string }).testId === testId);
    const agentLabel = (said?.output as { label?: TriageLabel | 'unknown' } | undefined)?.label;
    const decision = triageDecision({
      testId,
      title: failure.title,
      errorMessage: failure.errorMessage ?? '',
      label,
      agentLabel,
      by: reviewer(),
      note: opts.note,
    });
    new JsonlDecisionStore().record(decision);
    console.log(
      `Recorded: "${failure.title}" is ${label}${agentLabel && agentLabel !== label ? ` (triage had said ${agentLabel})` : ''}.\n` +
        `The same failure is answered from this from now on; failures with the same error in other tests show it to the model.`,
    );
  });

feedback
  .command('list')
  .description('the decisions recorded so far, newest first')
  .action(() => {
    const all = new JsonlDecisionStore().all().reverse();
    if (!all.length) return console.log('No decisions recorded yet.');
    for (const d of all)
      console.log(
        d.kind === 'triage'
          ? `${d.at.slice(0, 16).replace('T', ' ')}  triage  ${d.label.padEnd(12)} ${d.title}  (${d.by})${d.note ? ` — ${d.note}` : ''}`
          : `${d.at.slice(0, 16).replace('T', ' ')}  heal    ${d.verdict.padEnd(12)} ${d.locatorKey}: ${d.suggestion}  (${d.by})`,
      );
  });

agents
  .command('log')
  .description('the agent run log, newest first')
  .option('--limit <n>', 'how many runs', positiveInt, 20)
  .action((opts: { limit: number }) => console.log(formatAgentLog(new JsonlRunLog().read(opts.limit))));

// A plan of agent steps with a checkpoint after each one (.aiqa/runs/<id>/state.json). A run that
// was stopped half-way carries on with --resume, from the first step that has not finished.
agents
  .command('workflow')
  .description('run a plan of agent steps, saved after each step; --resume <id> carries on a stopped run')
  .argument('[plan]', 'a JSON plan: { "goal": "...", "steps": [{ "id", "kind", "input" }] }')
  .option('--resume <id>', 'carry on the saved run with this id')
  .option('--id <id>', 'the id for a new run (default: a random one)')
  .option('--list', 'list the saved runs, newest first')
  .action(async (planFile: string | undefined, opts: { resume?: string; id?: string; list?: boolean }) => {
    if (opts.list) return console.log(formatSavedRuns(listSavedRuns()));
    const env = loadEnv();
    const handlers = workflowHandlers({
      runs: loadRuns,
      model: chooseModel(env),
      log: new JsonlRunLog(),
      timeoutMs: env.AGENT_TIMEOUT_MS,
    });
    // A risky step shows the person its reason and what the run found so far; no terminal means no.
    const approve: StepApprover = async ({ step, evidence }) => {
      console.log(`\nStep ${step.id} (${step.kind}) changes something outside the run. ${step.why ?? ''}`);
      for (const e of evidence) console.log(`  ${e.stepId}: ${e.output.slice(0, 200)}`);
      return askOnTerminal('Run it?');
    };
    const options = { handlers, store: new FileCheckpointStore(), approve };
    let state;
    if (opts.resume) state = await resumeWorkflow(opts.resume, options);
    else if (planFile)
      state = await runWorkflow(readPlanFile(planFile, Object.keys(handlers)), { ...options, id: opts.id });
    else
      return console.log(
        'Give a plan file, --resume <id> or --list. See docs/architecture/ai-and-healing.md.',
      );
    console.log(formatWorkflowState(state));
    if (state.status !== 'done') process.exitCode = 1;
  });

// Playwright's own planner, generator and healer against ours, on the same tasks and the same checks
// (docs/agents-vs-playwright.md). The Playwright agents run in Claude Code; these commands set the
// tasks up and score what either side produced.
const compare = agents
  .command('compare')
  .description("score Playwright's test agents and ours on the same tasks (docs/agents-vs-playwright.md)");

compare
  .command('plan')
  .description('score plans against the live page: every quoted element must be on it')
  .argument(
    '<plans...>',
    'plan files, relative to packages/playwright-framework, e.g. specs/inventory.plan.md',
  )
  .option('--logged-in', 'read the page with the saved SauceDemo session (pnpm test:ui --project=auth once)')
  .action(async (plans: string[], opts: { loggedIn?: boolean }) => {
    let failed = 0;
    for (const file of plans) {
      const markdown = fs.readFileSync(insideDir(FRAMEWORK, file), 'utf8');
      const url =
        /^Page: (\S+)/m.exec(markdown)?.[1] ?? /https?:\/\/\S+/.exec(markdown)?.[0]?.replace(/[).,]+$/, '');
      if (!url) throw new Error(`${file} names no page (a "Page: <url>" line or any URL).`);
      const snapshot = await ariaSnapshotOf(url, opts.loggedIn ? SAUCE_SESSION : undefined);
      const score = scorePlan(markdown, snapshot);
      if (!score.passed) failed++;
      console.log(`${formatPlanScore(file, score)}\n  page: ${url}\n`);
    }
    process.exitCode = failed ? 1 : 0;
  });

compare
  .command('spec')
  .description('score a spec the way the generator eval does: lints clean and passes N runs in a row')
  .argument('<spec>', 'spec file, relative to packages/playwright-framework')
  .option('--runs <n>', 'runs in a row', positiveInt, 3)
  .action(async (file: string, opts: { runs: number }) => {
    const code = fs.readFileSync(insideDir(FRAMEWORK, file), 'utf8');
    const result = await specCheck(FRAMEWORK, file, opts.runs)(code, 1);
    console.log(
      result.ok
        ? `${file}: PASS (lint clean, ${opts.runs} runs in a row)`
        : `${file}: FAIL\n${result.errors}`, // NOSONAR the lint and test errors of the spec the person asked about
    );
    process.exitCode = result.ok ? 0 : 1;
  });

compare
  .command('heal-task')
  .description(`write the healing task (a spec whose locator broke) to ${HEAL_TASK_FILE}`)
  .action(() => {
    const target = path.join(FRAMEWORK, HEAL_TASK_FILE);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, HEAL_TASK);
    console.log(
      `wrote packages/playwright-framework/${HEAL_TASK_FILE}: it fails until its locator is fixed.\n` +
        'Give it to a healer, then score the result with "pnpm aiqa agents compare heal".',
    );
  });

compare
  .command('heal')
  .description('score the healed task: it passes 3 runs, the broken locator is gone, no assertion changed')
  .option(
    '--result <file>',
    'also write the score as JSON there, inside the repository (scripts/healer-row.mjs reads it)',
  )
  .action(async (opts: { result?: string }) => {
    const target = path.join(FRAMEWORK, HEAL_TASK_FILE);
    if (!fs.existsSync(target))
      throw new Error('No healing task: run "pnpm aiqa agents compare heal-task" first.');
    const healed = fs.readFileSync(target, 'utf8');
    const run = await specCheck(FRAMEWORK, HEAL_TASK_FILE, 3)(healed, 1);
    const score = scoreHeal(healed, run.ok);
    console.log(`heal task: ${score.passed ? 'PASS' : 'FAIL'}`);
    console.log(`  runs 3 in a row, lint clean: ${run.ok ? 'yes' : 'no'}`);
    console.log(`  broken locator replaced:     ${score.locatorChanged ? 'yes' : 'no'}`);
    console.log(
      `  assertions untouched:        ${score.assertionsTouched.length ? `no: ${score.assertionsTouched.join(' | ')}` : 'yes'}`,
    );
    // The task never stays in the suite: the healed copy is kept for review outside the test folders.
    const kept = path.join(FRAMEWORK_STATE, 'agents', 'compare', `heal-task-${Date.now()}.spec.ts`);
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.renameSync(target, kept);
    console.log(`  kept at ${path.relative(process.cwd(), kept)}`);
    if (opts.result) {
      const out = insideDir(REPO_ROOT, opts.result);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(
        out,
        `${JSON.stringify(
          {
            passed: score.passed,
            runsOk: run.ok,
            locatorChanged: score.locatorChanged,
            assertionsTouched: score.assertionsTouched,
            at: new Date().toISOString(),
          },
          null,
          2,
        )}\n`,
      );
    }
    process.exitCode = score.passed ? 0 : 1;
  });

// Retrieval over the repository's own knowledge (Phase 10, ADR 0020). R1: build and check the index.
// One story from requirement to release note in a single run (Phase 11, Sprint A3): nine steps, each
// saved and logged in .aiqa/runs/<id>/, with a person's yes before a step writes specs or starts
// browsers. docs/architecture/ai-and-healing.md has the steps and the gates.
program
  .command('orchestrate')
  .description(
    'one story from requirement to release note: plan, generate, execute, triage, bug, heal, report and release in one logged run',
  )
  .option(
    '--story <file-or-id>',
    'the story: a Gherkin, Markdown or text file inside the repository, or a story id (SHOP-12) to read from the tracker',
  )
  .addOption(
    new Option('--tracker <tracker>', 'where a story id is read from')
      .choices(STORY_TRACKERS)
      .default('jira'),
  )
  .option(
    '--specs <paths...>',
    'existing specs that test the story (repository-relative), run with the new ones',
  )
  .option('--approve <steps...>', 'agree up front to the risky steps: generate, execute, bug')
  .addOption(
    new Option(
      '--file-bugs <tracker>',
      "file the bug step's reports in a tracker (dry run unless --send)",
    ).choices(BUG_TRACKERS),
  )
  .option('--project <key>', 'with --file-bugs jira: the Jira project the bugs go to')
  .option('--send', 'with --file-bugs: really file the reports (asked for a yes at the bug step)')
  .addOption(
    new Option('--target <target>', 'demo target the specs open').choices(targetNames).default('saucedemo'),
  )
  .option('--path <path>', 'path relative to the target base URL', '/')
  .option('--runs <n>', 'runs in a row a generated spec must pass', positiveInt, 3)
  .option('--release <name>', 'the release the note is for (default: the story title)')
  .option('--id <id>', 'the id for a new run (default: from the story title and the time)')
  .option('--resume <id>', 'carry on a run that was cut off')
  .option('--list', 'list the saved runs, newest first')
  .action(
    async (opts: {
      story?: string;
      specs?: string[];
      approve?: string[];
      target: string;
      path: string;
      runs: number;
      release?: string;
      id?: string;
      resume?: string;
      list?: boolean;
      fileBugs?: string;
      project?: string;
      send?: boolean;
      tracker: string;
    }) => {
      if (opts.list) return console.log(formatSavedRuns(listSavedRuns()));
      // A saved run's plan says whether its bug step asks first, so filing is chosen when a run starts.
      if (opts.resume && opts.fileBugs)
        throw new ConfigError(
          "--file-bugs starts with a new run. File a resumed run's reports with aiqa agents file-bug.",
        );
      if (!opts.story && !opts.resume)
        return console.log(
          'Give --story <file>, --resume <id> or --list. See docs/architecture/ai-and-healing.md.',
        );
      const env = loadEnv();
      const model = chooseModel(env);
      const log = new JsonlRunLog();
      const call = { model, log, timeoutMs: env.AGENT_TIMEOUT_MS };
      const store = new FileCheckpointStore();
      const saved = opts.resume ? store.load(opts.resume) : undefined;
      if (opts.resume && !saved) throw new Error(`There is no saved run called ${opts.resume}.`);
      const since = saved?.startedAt ?? new Date().toISOString();
      const found = env.RAG_ENABLED ? knowledgeRetriever(env) : undefined;
      const generatorRetriever = agentRetriever('generator', env);
      const generate = specGenerator({
        framework: FRAMEWORK,
        root: REPO_ROOT,
        url: new URL(opts.path, targetUrl(opts.target as TargetName)).toString(),
        examples: [
          'tests/seed.spec.ts',
          'tests/journeys/checkout.spec.ts',
          'src/pages/saucedemo/inventory.page.ts',
        ],
        check: (file) => specCheck(FRAMEWORK, file, opts.runs),
        rejectedDir: path.join(FRAMEWORK_STATE, 'agents', 'rejected'),
        ...call,
        ...(generatorRetriever ? { retriever: generatorRetriever } : {}),
      });
      const proposeHeals = healProposer({
        since,
        events: () => {
          const repo = createHealRepository(FRAMEWORK_STATE);
          try {
            return repo.listEvents();
          } finally {
            repo.close();
          }
        },
        // apply is off: the run only proposes; `aiqa agents heal-review --apply` writes, with a yes.
        review: (events) =>
          reviewHeals(events, {
            root: FRAMEWORK,
            sources: readPatchableSources(FRAMEWORK),
            ...call,
            apply: false,
          }),
      });
      const agreed = preApproved(opts.approve);
      const approve: StepApprover = async ({ step, evidence }) => {
        if (agreed.has(step.kind)) return true;
        console.log(`\nStep ${step.id} changes something outside the run: ${step.why ?? ''}`);
        for (const e of evidence) console.log(`  ${e.stepId}: ${e.output.slice(0, 200)}`);
        return askOnTerminal('Run it?');
      };
      const fromTracker =
        opts.story && !fs.existsSync(insideDir(REPO_ROOT, opts.story)) && isStoryId(opts.story, opts.tracker)
          ? await fetchStory(
              bugTracker({ tracker: opts.tracker, story: opts.story }, env),
              opts.story,
              REPO_ROOT,
            )
          : undefined;
      if (fromTracker) {
        console.log(`Story ${fromTracker.story.key}: ${fromTracker.story.title} (${fromTracker.story.url})`);
        if (fromTracker.warning) console.log(fromTracker.warning);
      }
      const storyPath = fromTracker?.file ?? opts.story;
      const story = storyPath ? fs.readFileSync(insideDir(REPO_ROOT, storyPath), 'utf8') : '';
      // The parser's title, so the run's id and goal name the story as the requirement step reads it.
      const title = story ? parseStory(story).story.title : (saved?.goal ?? 'story');
      const id = opts.resume ?? opts.id ?? orchestrationRunId(title);
      // Built before the run, so a missing setting stops it before anything has run.
      const planned: string[] = [];
      // A story read from the same tracker is the one each bug is linked to.
      const linkTo = fromTracker && opts.fileBugs === opts.tracker ? fromTracker.story.key : undefined;
      const fileBug = opts.fileBugs
        ? runBugFiler(
            bugTracker(
              {
                tracker: opts.fileBugs,
                ...(opts.project ? { project: opts.project } : {}),
                ...(linkTo ? { story: linkTo } : {}),
                ...(opts.send ? { send: true } : {}),
              },
              env,
            ),
            {
              folder: path.join(RUNS_DIR, id),
              root: REPO_ROOT,
              tracker: opts.fileBugs,
              planned,
              ...(linkTo ? { story: linkTo } : {}),
            },
          )
        : undefined;
      const state = await runOrchestration(
        opts.resume
          ? { resume: opts.resume }
          : {
              id,
              story: {
                story,
                title,
                specs: opts.specs ?? [],
                writesSpecs: Boolean(model.model),
                filesBugs: Boolean(opts.fileBugs && opts.send),
              },
            },
        {
          store,
          approve,
          deps: {
            ...call,
            ...(found?.retriever ? { retriever: found.retriever } : {}),
            generate,
            runner: playwrightRunner(REPO_ROOT, () => loadRuns(undefined, 50)),
            proposeHeals,
            ...(fileBug ? { fileBug } : {}),
            ...(opts.release ? { release: opts.release } : {}),
          },
          onStep: (result) => console.log(`  ${result.status.padEnd(7)} ${result.stepId}`),
        },
      );
      const folder = path.relative(process.cwd(), path.join(RUNS_DIR, state.id));
      const web = process.env.AIQA_WEB_URL ?? 'http://localhost:3200';
      console.log(`\n${formatOrchestration(state, folder, `${web}/workflows/${state.id}`)}`);
      if (planned.length)
        console.log(`\nNothing was filed. Add --send to file these:\n\n${planned.join('\n\n')}`);
      if (state.status !== 'done') process.exitCode = 1;
    },
  );

/** `--lookup` on search and eval: the domain records a question names, before the search's hits. Without
 * a flag it runs only when the search is on keywords alone (see LookupSearchOptions.lookup). */
const LOOKUP_HELP =
  'look the question up in memories/repo/domain first (endpoints, events, rules, jobs), then search; on by itself for a keyword-only search';

const rag = program
  .command('rag')
  .description("search the repository's docs, code and history: build and check the index");

/** Prints a progress line at most every two seconds, and always the last one ("N of N"). */
function throttle(print: (message: string) => void): (message: string) => void {
  let last = 0;
  return (message) => {
    const done = /(\d+) of \1\b/.test(message);
    if (done || Date.now() - last >= 2000) {
      last = Date.now();
      print(message);
    }
  };
}

/** The search filter from --source, --kind, --since, --until and --trusted-only. */
function ragFilter(opts: FilterFlags): SearchFilter {
  try {
    return parseFilterFlags(opts);
  } catch (error) {
    // A wrong flag is the person's typo, not a crash: say which flag and what it takes.
    console.error((error as Error).message);
    process.exit(2);
  }
}

/** The filter flags `rag search` and `rag ask` share. */
function withFilterFlags(command: Command): Command {
  return command
    .option(
      '--source <names>',
      'only these sources, comma-separated: library,adr,learning,docs,ai-kit,readme,domain,code,interview,run-history,decisions,jira,confluence,wiki',
    )
    .option('--kind <kinds>', `only these kinds, comma-separated: ${DOCUMENT_KINDS.join(',')}`)
    .option('--since <day>', 'only documents dated on or after this day (YYYY-MM-DD); undated ones drop out')
    .option('--until <day>', 'only documents dated on or before this day (YYYY-MM-DD)')
    .option('--trusted-only', "leave out run errors and people's notes");
}

interface RagSourceOptions {
  runHistory: boolean;
  decisions: boolean;
}

rag
  .command('index')
  // The roadmap's name for it (Phase 12, I8).
  .alias('ingest')
  .description('build or refresh the local index; only changed documents are chunked and embedded again')
  .addOption(
    new Option(
      '--embedder <name>',
      'auto: Ollama when AI_ENABLED is true and the model answers, otherwise keyword-only',
    )
      .choices(['auto', 'ollama', 'fake', 'none'])
      .default('auto'),
  )
  .option(
    '--rebuild',
    'start from an empty index (needed to change the embedding model or after a schema change)',
  )
  .option('--no-run-history', 'leave past test failures out')
  .option('--no-decisions', "leave people's decisions on agent output out")
  .action(async (opts: RagSourceOptions & { embedder: EmbedderChoice; rebuild?: boolean }) => {
    const env = loadEnv();
    const { embedder, reason } = await chooseEmbedder(opts.embedder, env);
    const store = openStore(env.RAG_STORE);
    try {
      const documents = await collectDocuments({
        runHistory: opts.runHistory,
        decisions: opts.decisions,
        knowledge: knowledgeSourcesFrom(env.RAG_SOURCES),
        onSkip: ({ path: file, reason }) => console.log(`  skipped ${file}: ${reason}`),
      });
      const report = await indexDocuments({
        store,
        embedder,
        documents,
        chunkSize: env.RAG_CHUNK_SIZE,
        rebuild: opts.rebuild,
        onProgress: throttle((message) => console.log(`  ${message}`)),
      });
      console.log(
        formatIndexReport(report, reason, path.relative(process.cwd(), store.location) || store.location),
      );
    } finally {
      await store.close();
    }
  });

rag
  .command('sync')
  .description(
    'fetch Jira issues, Confluence pages or the GitHub Wiki for the index (reads only; RAG_SOURCES picks what rag index takes)',
  )
  .argument('[sources...]', 'jira, confluence, wiki (default: the ones in RAG_SOURCES)')
  .option('--full', 'fetch everything again and drop what the service no longer has')
  .action(async (sources: string[], opts: { full?: boolean }) => {
    console.log(await syncKnowledge(sources, { full: opts.full }, loadEnv()));
  });

rag
  .command('status')
  .description('what is in the index, and which documents changed since it was built')
  .option('--no-run-history', 'leave past test failures out of the comparison')
  .option('--no-decisions', "leave people's decisions out of the comparison")
  .option('--strict', 'exit 1 when the index is missing or out of date')
  .action(async (opts: RagSourceOptions & { strict?: boolean }) => {
    const env = loadEnv();
    const store = openStore(env.RAG_STORE);
    try {
      const status = await indexStatus(
        store,
        await collectDocuments({
          runHistory: opts.runHistory,
          decisions: opts.decisions,
          knowledge: knowledgeSourcesFrom(env.RAG_SOURCES),
        }),
      );
      console.log(formatIndexStatus(status));
      if (opts.strict && !status.upToDate) process.exitCode = 1;
    } finally {
      await store.close();
    }
  });

const ragSearchCommand = rag
  .command('search')
  .description('the chunks that best match a question: keyword and vector search merged')
  .argument('<query...>', 'what to look for')
  .option('-k, --top <n>', 'how many results (default RAG_TOP_K)', (v) => Number.parseInt(v, 10));
withFilterFlags(ragSearchCommand)
  .addOption(rewriteOption())
  .addOption(rerankOption())
  .option('--lookup', LOOKUP_HELP)
  .option('--no-lookup', 'never look up domain records')
  .option('--json', 'print the hits as JSON')
  .action(
    async (
      words: string[],
      opts: FilterFlags & {
        top?: number;
        json?: boolean;
        rewrite: RewriteMode;
        rerank: RerankMode;
        lookup?: boolean;
      },
    ) => {
      const filter = ragFilter(opts);
      const env = loadEnv();
      const { embedder } = await chooseEmbedder('auto', env);
      const store = openStore(env.RAG_STORE);
      try {
        const query = {
          store,
          embedder,
          query: words.join(' '),
          topK: opts.top ?? env.RAG_TOP_K,
          filter,
          rewriter: chooseRewriter(opts.rewrite, createProvider(env), { timeoutMs: env.OLLAMA_TIMEOUT_MS }),
          reranker: chooseReranker(opts.rerank, env.RAG_RERANK_MODEL),
        };
        const result = await lookupThenSearch({ ...query, lookup: opts.lookup });
        if (!opts.json && result.queries.length > 1)
          console.log(`Also searched: ${result.queries.slice(1).join(' | ')}\n`);
        if (!opts.json && result.reranked) console.log(`Reranked by ${result.reranked}.\n`);
        if (result.rerankError) console.error(`${result.rerankError}\n`);
        console.log(opts.json ? JSON.stringify(result, null, 2) : formatHits(result));
      } finally {
        await store.close();
      }
    },
  );

const ragAskCommand = rag
  .command('ask')
  // The roadmap's name for it (Phase 12, I8).
  .alias('query')
  .description(
    'an answer from the docs by the local model, every claim cited and checked; the sources alone when AI is off',
  )
  .argument('<question...>', 'the question')
  .option('-k, --top <n>', 'how many sources the model reads (default RAG_TOP_K)', (v) =>
    Number.parseInt(v, 10),
  );
withFilterFlags(ragAskCommand).action(async (words: string[], opts: FilterFlags & { top?: number }) => {
  // Checked before the index is opened, so a wrong flag exits without leaving it open.
  const filter = ragFilter(opts);
  const env = loadEnv();
  const { embedder } = await chooseEmbedder('auto', env);
  const store = openStore(env.RAG_STORE);
  try {
    const outcome = await ask({
      store,
      embedder,
      llm: createProvider(env),
      query: words.join(' '),
      topK: opts.top ?? env.RAG_TOP_K,
      filter,
      timeoutMs: env.OLLAMA_TIMEOUT_MS,
      minSimilarity: env.RAG_MIN_SIMILARITY,
    });
    console.log(formatAsk(outcome));
  } finally {
    await store.close();
  }
});

/**
 * `--rewrite` for search and eval: none (the default Phase 10 measured), rules (code names split
 * and testing synonyms, no model) or model (the local model's wordings, rules when it is off).
 */
function rerankOption(): Option {
  return new Option(
    '--rerank <mode>',
    'reorder the candidates with a local cross-encoder: none, or model (RAG_RERANK_MODEL, downloaded on first use)',
  )
    .choices([...RERANK_MODES])
    .default('none');
}

function rewriteOption(): Option {
  return new Option(
    '--rewrite <mode>',
    'also search other wordings and merge: none, rules (no model), or model (the local model)',
  )
    .choices([...REWRITE_MODES])
    .default('none');
}

/**
 * The run history's "rag" runs as the gate reads them, oldest first. A run passed when every result
 * in it passed, so a night that failed the gate or the floor never becomes the one to beat.
 */
function ragGateHistory(runs: readonly StoredRun[]): GateRun[] {
  return runs
    .filter((r) => r.run.suite === 'rag')
    .map((r) => {
      const retrieval = r.results.find((x) => x.testId === 'rag:retrieval')?.metrics;
      const answers = r.results.find((x) => x.testId === 'rag:answers')?.metrics;
      return {
        environment: r.run.environment,
        passed: r.results.every((x) => x.status === 'passed'),
        ...(retrieval ? { retrieval: { metrics: retrieval } } : {}),
        // Runs recorded before "asked" was kept count as a different sample, so they are not compared.
        ...(answers
          ? { answers: { metrics: answers, asked: answers.asked ?? -1, skipped: answers.skipped ?? 0 } }
          : {}),
      };
    });
}

const FAITHFULNESS_RUBRIC = [
  {
    id: 'grounded',
    question: 'Is every claim in the answer stated in the numbered sources, with nothing added?',
  },
  {
    id: 'cited-right',
    question: 'Does each [n] citation point at a source that says what the sentence says?',
  },
  { id: 'answers', question: 'Does the answer address the question that was asked?' },
] as const;

rag
  .command('eval')
  .description(
    'recall@k and MRR of retrieval on the golden questions (packages/rag-engine/eval/golden.jsonl); with --answers, the answers too',
  )
  .addOption(
    new Option(
      '--embedder <name>',
      'auto: Ollama when AI_ENABLED is true and the model answers, otherwise keyword-only',
    )
      .choices(['auto', 'ollama', 'fake', 'none'])
      .default('auto'),
  )
  .option('-k <n>', 'how many results count', (v) => Number.parseInt(v, 10), 5)
  .addOption(
    new Option(
      '--store <kind>',
      'where the eval builds its index: sqlite (the store people search), memory, or pgvector (RAG_DATABASE_URL)',
    )
      .choices(['sqlite', 'memory', 'pgvector'])
      .default('sqlite'),
  )
  .addOption(
    new Option('--questions <set>', 'golden, or holdout: the questions the search is never tuned on')
      .choices(['golden', 'holdout'])
      .default('golden'),
  )
  .option('--min-recall <ratio>', 'exit 1 below this recall, e.g. 0.8', (v) => Number.parseFloat(v))
  .addOption(rewriteOption())
  .addOption(rerankOption())
  .option('--lookup', LOOKUP_HELP)
  .option('--no-lookup', 'never look up domain records')
  .option(
    '--answers',
    'also ask the local model every golden question and the not-in-the-docs ones (needs a model)',
  )
  .option('--judge', 'with --answers: score faithfulness with the judge model, 1 to 5')
  .option(
    '--max-questions <n>',
    'with --answers: ask at most this many, spread over both question sets (the nightly; the weekly run asks all)',
    (v) => Number.parseInt(v, 10),
  )
  .option(
    '--budget <minutes>',
    'with --answers: stop asking new questions after this many minutes and record what was measured',
    (v) => Number.parseFloat(v),
  )
  .option('--record', 'save the scores to the run history as suite "rag"')
  .option(
    '--gate',
    'exit 1 when a measure fell since the last passing run in the same setup (the nightly; see RAG_GATE_MEASURES)',
  )
  .option('--out <file>', 'also write the full report as JSON')
  .action(
    async (opts: {
      embedder: EmbedderChoice;
      k: number;
      minRecall?: number;
      answers?: boolean;
      judge?: boolean;
      maxQuestions?: number;
      budget?: number;
      record?: boolean;
      gate?: boolean;
      out?: string;
      store: 'sqlite' | 'memory' | 'pgvector';
      questions: 'golden' | 'holdout';
      rewrite: RewriteMode;
      rerank: RerankMode;
      lookup?: boolean;
    }) => {
      const env = loadEnv();
      // The budget counts from the start, so building the index uses it too: the stage's own timeout
      // in Jenkins covers the whole command, and the answers must stop before that kills it.
      const stopAt = opts.budget === undefined ? undefined : Date.now() + opts.budget * 60_000;
      if (opts.judge && !opts.answers) throw new Error('--judge scores answers: add --answers.');
      if ((opts.maxQuestions !== undefined || opts.budget !== undefined) && !opts.answers)
        throw new Error('--max-questions and --budget limit the answers: add --answers.');
      if (opts.maxQuestions !== undefined && !(opts.maxQuestions > 0))
        throw new Error('--max-questions needs a whole number above 0.');
      if (opts.budget !== undefined && !(opts.budget > 0)) throw new Error('--budget needs minutes above 0.');
      const llm = createProvider(env);
      if (opts.answers && !(await llm.isAvailable()))
        throw new Error(
          'The answer eval needs the local model: set AI_ENABLED=true and start Ollama (see .env.example).',
        );
      const judgeModel = chooseJudge(env);
      if (opts.judge && !judgeModel.model)
        throw new Error('--judge needs a judge model: set AI_ENABLED=true or AGENT_PROVIDER.');
      const started = new Date().toISOString();
      const { embedder, reason } = await chooseEmbedder(opts.embedder, env);
      // A fresh index: the eval measures the pipeline on the repository as it is, and leaves the
      // person's own index alone. Run history and decisions are left out so CI and laptop agree.
      // The default is SQLite in memory: the store `rag index` writes, with its word stemming. The memory
      // store matches exact words only, so it scored 7.5 points below what people get (24 Dec).
      // --store pgvector measures Postgres full-text and pgvector search in a schema of its own.
      let store: VectorStore =
        opts.store === 'sqlite' ? new SqliteVectorStore(':memory:') : new MemoryVectorStore();
      if (opts.store === 'pgvector') {
        if (!env.RAG_DATABASE_URL) throw new Error('--store pgvector needs RAG_DATABASE_URL.');
        store = new PgVectorStore(env.RAG_DATABASE_URL, 'rag_eval');
        await store.clear();
      }
      await indexDocuments({
        store,
        embedder,
        documents: await collectDocuments({ runHistory: false, decisions: false }),
        chunkSize: env.RAG_CHUNK_SIZE,
      });
      const golden = readGolden(opts.questions === 'holdout' ? HOLDOUT_FILE : GOLDEN_FILE);
      const rewriter = chooseRewriter(opts.rewrite, llm, { timeoutMs: env.OLLAMA_TIMEOUT_MS });
      const records = opts.lookup === false ? [] : readDomainRecords();
      let lookedUp = 0;
      const reranker = chooseReranker(opts.rerank, env.RAG_RERANK_MODEL);
      // A reranker that fails keeps the search order, which would measure the search, not the
      // reranker: the eval stops on the first failure instead.
      const report = await runRetrievalEval(
        golden,
        async (question) => {
          const query = { store, embedder, query: question, topK: opts.k, rewriter, reranker };
          const found = await lookupThenSearch({ ...query, records, lookup: opts.lookup });
          if (found.lookedUp) lookedUp++;
          if (found.rerankError) throw new Error(found.rerankError);
          return found.hits;
        },
        opts.k,
      );
      if (opts.rewrite !== 'none') console.log(`Query rewriting: ${opts.rewrite}.`);
      if (reranker) console.log(`Reranked by ${reranker.label}.`);
      if (lookedUp) console.log(`Domain lookup first: used for ${lookedUp} questions.`);
      console.log(formatRetrievalEval(report, reason));

      let answers: Awaited<ReturnType<typeof runAnswerEval>> | undefined;
      if (opts.answers) {
        const faithfulness: FaithfulnessJudge | undefined = opts.judge
          ? async (question, outcome) => {
              const verdict = await judge(
                `Answer this question from the numbered sources only.\nQuestion: ${question}\n\n${buildContext(outcome.search.hits).text}`,
                outcome.answer,
                FAITHFULNESS_RUBRIC,
                { model: judgeModel, log: new JsonlRunLog(), timeoutMs: env.AGENT_TIMEOUT_MS },
              );
              if (verdict.mean === undefined) return undefined;
              // Faithfulness stays the mean of all three criteria, as it was recorded before answer
              // relevance had its own measure, so the nights before and after compare.
              const relevance = verdict.scores.find((s) => s.criterion === 'answers')?.score;
              return { faithfulness: verdict.mean, ...(relevance === undefined ? {} : { relevance }) };
            }
          : undefined;
        console.log('');
        const picked = sampleEvalQuestions(
          golden,
          readNegatives(),
          opts.maxQuestions ?? Number.POSITIVE_INFINITY,
        );
        if (opts.maxQuestions !== undefined)
          console.log(
            `Asking ${picked.golden.length + picked.negatives.length} of the questions (--max-questions ${opts.maxQuestions}).`,
          );
        answers = await runAnswerEval({
          golden: picked.golden,
          negatives: picked.negatives,
          ...(stopAt === undefined ? {} : { stopAt }),
          ask: (question) =>
            ask({
              store,
              embedder,
              llm,
              query: question,
              topK: env.RAG_TOP_K,
              timeoutMs: env.OLLAMA_TIMEOUT_MS,
              minSimilarity: env.RAG_MIN_SIMILARITY,
            }),
          ...(faithfulness ? { judge: faithfulness } : {}),
          onProgress: (done, total) => {
            if (done % 10 === 0 || done === total) console.log(`asked ${done} of ${total}`);
          },
        });
        console.log(formatAnswerEval(answers));
      }

      if (opts.out) {
        fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
        fs.writeFileSync(
          opts.out,
          `${JSON.stringify({ embedder: embedder.model, chunkSize: env.RAG_CHUNK_SIZE, ...report, answers }, null, 2)}\n`,
        );
      }
      const belowFloor = opts.minRecall !== undefined && report.recall < opts.minRecall;
      // The gate compares runs with the same set-up, so the store, rewriting and lookups are part of it.
      const environment = `${embedder.model}, ${opts.store}${opts.questions === 'golden' ? '' : `, ${opts.questions}`}${opts.rewrite === 'none' ? '' : `, rewrite ${opts.rewrite}`}${lookedUp ? ', lookup' : ''}${reranker ? `, rerank ${reranker.label}` : ''}${opts.judge ? `, judged by ${judgeModel.label}` : ''}`;
      const retrievalMetrics = {
        recall: report.recall,
        mrr: report.mrr,
        precision: report.precision,
        context_recall: report.contextRecall,
      };
      const answerMetrics = answers && {
        answered: answers.answered,
        cited_expected: answers.citedExpected,
        declined: answers.declined,
        asked: answers.scores.length,
        ...(answers.faithfulness === undefined ? {} : { faithfulness: answers.faithfulness }),
        ...(answers.relevance === undefined ? {} : { relevance: answers.relevance }),
        ...(answers.skipped ? { skipped: answers.skipped } : {}),
      };
      let gateFailed = { retrieval: false, answers: false };
      if (opts.gate) {
        const now: GateRun = {
          environment,
          passed: true,
          retrieval: { metrics: retrievalMetrics },
          ...(answerMetrics
            ? {
                answers: {
                  metrics: answerMetrics,
                  asked: answerMetrics.asked,
                  skipped: answers?.skipped ?? 0,
                },
              }
            : {}),
        };
        const history = createRunRepository(HISTORY_DIR);
        const result = compareRagRuns(now, ragGateHistory(history.listRuns(500)));
        history.close();
        console.log(`\n${formatGate(result)}`);
        gateFailed = {
          retrieval: result.drops.some((d) => d.measure.part === 'retrieval'),
          answers: result.drops.some((d) => d.measure.part === 'answers'),
        };
      }
      if (opts.record) {
        const runId = randomUUID();
        const repo = createRunRepository(HISTORY_DIR);
        repo.saveRun({
          run: {
            id: runId,
            suite: 'rag',
            pipeline: pipelineName(),
            startedAt: started,
            finishedAt: new Date().toISOString(),
            environment,
          },
          results: [
            {
              runId,
              testId: 'rag:retrieval',
              retry: 0,
              title: `rag › retrieval recall@${opts.k}`,
              file: 'rag/retrieval',
              project: embedder.model,
              status: belowFloor || gateFailed.retrieval ? 'failed' : 'passed',
              durationMs: 0,
              metrics: retrievalMetrics,
            },
            ...(answers
              ? [
                  {
                    runId,
                    testId: 'rag:answers',
                    retry: 0,
                    title: 'rag › answers',
                    file: 'rag/answers',
                    project: embedder.model,
                    status: gateFailed.answers ? ('failed' as const) : ('passed' as const),
                    durationMs: 0,
                    metrics: answerMetrics ?? {},
                  },
                ]
              : []),
          ],
        });
        repo.close();
        console.log(`\nRecorded as run ${runId} in the run history (suite "rag").`);
      }
      if (store instanceof PgVectorStore) await store.dropSchema();
      await store.close();
      if (belowFloor) {
        console.log(`Recall ${report.recall} is below the floor of ${opts.minRecall}.`);
        process.exitCode = 1;
      }
      if (gateFailed.retrieval || gateFailed.answers) process.exitCode = 1;
    },
  );

/** What `aiqa automate` needs for every case: the demo sites, the model, whether to run, the log. */
interface AutomateContext {
  targetList: { name: string; baseUrl: string }[];
  model: ReturnType<typeof chooseModel>;
  /** Who reviews the spec; the agent model when not set. The eval passes the calibrated judge. */
  judge?: ReturnType<typeof chooseModel>;
  run: boolean;
  /** Browsers the spec runs in once Chromium passed (`--browsers`); none by default. */
  browsers?: OtherBrowser[];
  log: RunLog;
}

/**
 * One test case through the pipeline (map, generate and check, run and fix, review, evidence pack),
 * printing as it goes. Shared by `aiqa automate` and its eval, so the eval measures exactly what a
 * person gets. `failed` is what sets the command's exit code.
 */
async function automateCase(
  tc: TestCase,
  folder: string,
  ctx: AutomateContext,
): Promise<Omit<AutomateEvalOutcome, 'minutes' | 'tokens'> & { failed: boolean }> {
  const shown = path.relative(REPO_ROOT, folder);
  console.log(`\nGenerating ${tc.id}: ${tc.title}`);
  const { model, log, targetList } = ctx;
  const { mapping, examples } = mapForGeneration(FRAMEWORK, tc, targetList);
  if (!mapping.target) {
    saveGeneration(folder, tc, { mapping });
    console.log(`  Not generated: ${mapping.reason}`);
    return { id: tc.id, stage: 'map', runs: 0, reason: mapping.reason, failed: true };
  }
  if (!model.model) {
    // AI is optional (ADR 0004): with no model the person gets an outline to finish by hand.
    saveGeneration(folder, tc, { mapping, code: draftSpec(tc, mapping), specName: 'draft.spec.ts' });
    console.log(
      `  No model is set (AI_ENABLED or AGENT_PROVIDER): wrote an outline to ${shown}/draft.spec.ts.`,
    );
    if (ctx.run) console.log('  Not run: an outline has no assertions to run until it is finished by hand.');
    return {
      id: tc.id,
      stage: 'generate',
      runs: 0,
      reason: 'No model is set, so only an outline was written.',
      failed: false,
    };
  }
  const url = tc.url ?? mapping.target.baseUrl;
  const shownExamples = examples.map((p) => ({
    path: p,
    code: fs.readFileSync(path.join(FRAMEWORK, p), 'utf8'),
  }));
  if (mapping.needsSnapshot) {
    // No page objects cover this site yet: the page's accessibility tree gives the locators.
    console.log(`  Reading the accessibility tree of ${url}…`);
    shownExamples.push({ path: `accessibility tree of ${url}`, code: await ariaSnapshotOf(url) });
  }
  const specFile = automateSpecFile(tc);
  const check = withPreRunChecks(
    specFile,
    tc,
    { targets: targetList, target: mapping.target },
    specCheck(FRAMEWORK, specFile, 0),
  );
  const generate = async (more: { maxAttempts: number; start?: { code: string; errors: string } }) => {
    try {
      return await generateSpec(
        { scenario: testCaseScenario(tc), file: specFile, examples: shownExamples, url },
        check,
        {
          model,
          log,
          timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
          retriever: agentRetriever('generator', loadEnv()),
          automate: true,
          ...more,
        },
      );
    } finally {
      // The spec was in the framework only to be checked; it goes in for real when a person approves.
      fs.rmSync(insideDir(FRAMEWORK, specFile), { force: true });
    }
  };
  const result = await generate({ maxAttempts: 3 });
  const map = saveGeneration(folder, tc, {
    mapping,
    code: result.code,
    specName: result.status === 'passed' ? 'spec.ts' : 'rejected.spec.ts',
  });
  if (result.status === 'passed') {
    console.log(
      `  PASSED the review rules, lint and type-check after ${result.attempts} attempt(s): ${shown}/spec.ts`,
    );
    if (map)
      console.log(`  ${map.expectedCovered} of ${map.expectedTotal} expected results have an assertion.`);
    let finalCode = result.code ?? '';
    let run: RunFixResult | undefined;
    let browsers: BrowserRun[] | undefined;
    if (ctx.run && result.code) {
      console.log('  Running it in Chromium with a trace…');
      const ran = await runAndFix(result.code, {
        file: specFile,
        title: tc.title,
        run: chromiumRunner(FRAMEWORK, specFile, folder, REPO_ROOT),
        // A script problem goes back to the generator with the run's error and trace; the
        // correction must pass the same checks before it is run.
        fix: async (code, errors) => {
          const fixed = await generate({ maxAttempts: 1, start: { code, errors } });
          return fixed.status === 'passed' ? fixed.code : undefined;
        },
        triage: { model, log },
      });
      if (ran.code !== result.code) saveGeneration(folder, tc, { mapping, code: ran.code });
      fs.writeFileSync(path.join(folder, 'run-fix.json'), `${JSON.stringify(ran, null, 2)}\n`);
      fs.writeFileSync(path.join(folder, 'run-fix.md'), formatRunFix(ran));
      console.log(`  ${ran.reason}`);
      console.log(`  Tries and evidence: ${shown}/run-fix.md`);
      if (ran.bug) {
        const report = await reportBug(ran.bug, { model, log, timeoutMs: loadEnv().AGENT_TIMEOUT_MS });
        const bugFile = writeBugReport(folder, report);
        console.log(`  Bug report: ${path.relative(REPO_ROOT, bugFile)}`);
      }
      finalCode = ran.code;
      run = ran;
      if (ran.status === 'passed' && ctx.browsers?.length) {
        console.log(`  Passed in Chromium; running it in ${ctx.browsers.join(' and ')}…`);
        browsers = await runInBrowsers(finalCode, ctx.browsers, (b) =>
          browserRunner(FRAMEWORK, specFile, folder, REPO_ROOT, b),
        );
        for (const b of browsers)
          console.log(`  ${b.browser}: ${b.status}${b.error ? `, ${b.error.split('\n')[0]}` : ''}`);
      }
    }
    // The review and the evidence pack: what a person reads before approving (or not).
    const review = await reviewGeneratedSpec(tc, specFile, finalCode, {
      model: ctx.judge ?? model,
      log,
      timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
    });
    const repoFile = path.relative(REPO_ROOT, path.join(FRAMEWORK, specFile)).replaceAll('\\', '/');
    const record = writeEvidence(
      folder,
      {
        testCase: tc,
        file: repoFile,
        map: assertionMap(tc, finalCode),
        run,
        ...(browsers ? { browsers } : {}),
        review,
        diff: newFileDiff(repoFile, finalCode),
      },
      finalCode,
    );
    console.log(
      `  Review score ${record.score} of 5 (${record.scoredBy === 'judge' ? 'by the judge model' : 'by the rules'}). ${record.reason}`,
    );
    console.log(`  Evidence pack: ${shown}/evidence.md`);
    if (record.ready) console.log(`  To approve it: pnpm aiqa automate-approve ${tc.id}`);
    return {
      id: tc.id,
      stage: record.ready
        ? 'ready'
        : (run && run.status !== 'passed') || failedBrowser(browsers)
          ? 'run'
          : 'review',
      runs: run?.tries.length ?? 0,
      runStatus: run?.status,
      score: record.score,
      scoredBy: record.scoredBy,
      reason: record.reason,
      failed: (run !== undefined && run.status !== 'passed') || failedBrowser(browsers) !== undefined,
    };
  } else {
    console.log(`  FAILED after ${result.attempts} attempt(s); kept for review at ${shown}/rejected.spec.ts`);
    console.log(
      (result.errors ?? '')
        .split('\n')
        .slice(0, 12)
        .map((l) => `    ${l}`)
        .join('\n'),
    );
    return {
      id: tc.id,
      stage: 'generate',
      runs: 0,
      reason: `The spec failed the review rules, lint or type-check after ${result.attempts} attempt(s).`,
      failed: true,
    };
  }
}

program
  .command('automate')
  .description(
    'test case to automation: read a test case (manual steps, Gherkin, CSV, Excel, TestRail or Xray), show it back, and with --generate write a checked spec for it',
  )
  .argument(
    '<file-or-story>',
    'the test case file inside the repository, or a story id (SHOP-12) to read from the tracker',
  )
  .addOption(
    new Option('--tracker <tracker>', 'where a story id is read from')
      .choices(STORY_TRACKERS)
      .default('jira'),
  )
  .option('--test-case <id>', "with a story id: read the story's test case from a test management tool")
  .addOption(
    new Option('--test-tool <tool>', 'with --test-case: TestRail, Xray or Zephyr Scale').choices(
      RESULT_TARGETS,
    ),
  )
  .addOption(
    new Option('--format <format>', 'how the file is written').choices([...AUTOMATE_FORMATS]).default('auto'),
  )
  .option('--case <id>', 'only the test case with this id')
  .option('--json', 'print the test cases as JSON instead of text')
  .option(
    '--generate',
    'map each case onto the repository and write a spec that passes the review rules, lint and type-check (a model writes it; with AI off, an outline)',
  )
  .option(
    '--run',
    'with --generate: run the spec in Chromium with a trace; Triage sends script problems back for a fix (three tries in all) and product failures to the bug agent',
  )
  .option(
    '--browsers <which>',
    'with --run: also run the spec in other browsers once it passes in Chromium: all, or firefox,webkit',
    'chromium',
  )
  .action(
    async (
      file: string,
      opts: {
        format: (typeof AUTOMATE_FORMATS)[number];
        case?: string;
        json?: boolean;
        generate?: boolean;
        run?: boolean;
        tracker: string;
        testCase?: string;
        testTool?: string;
        browsers: string;
      },
    ) => {
      const browsers = otherBrowsers(opts.browsers);
      if (browsers.length && !opts.run)
        throw new ConfigError(
          '--browsers needs --run: the other browsers run the spec once Chromium passed.',
        );
      const source = await automateSource(file, opts);
      const all = await readTestCaseFile(insideDir(REPO_ROOT, source), { format: opts.format });
      const cases = opts.case ? all.filter((c) => c.id === opts.case) : all;
      if (cases.length === 0)
        throw new Error(
          `There is no test case with id ${opts.case}; the file has ${all.map((c) => c.id).join(', ')}.`,
        );
      // The reading is kept under .aiqa/, which the agents may write without asking (ADR 0014).
      const folders = saveTestCases(cases, path.join(REPO_ROOT, '.aiqa', 'automate'));
      console.log(opts.json ? JSON.stringify(cases, null, 2) : formatShowBack(cases, folders, REPO_ROOT));
      if (opts.run && !opts.generate) throw new Error('--run needs --generate: there is no spec to run yet.');
      if (!opts.generate) return;

      // Local copies (TARGET_SAUCEDEMO_URL=http://localhost:3000) count as the same demo site.
      const targetList = targetNames.map((name) => ({ name, baseUrl: resolveTarget(name).baseUrl }));
      const ctx = {
        targetList,
        model: chooseModel(loadEnv()),
        run: Boolean(opts.run),
        browsers,
        log: new JsonlRunLog(),
      };
      for (const [i, tc] of cases.entries()) {
        const outcome = await automateCase(tc, folders[i]!, ctx);
        if (outcome.failed) process.exitCode = 1;
      }
    },
  );

/**
 * The file `aiqa automate` reads: the one given, or a story fetched from the tracker (its Gherkin
 * scenarios, or the test case named with --test-case), written under .aiqa/stories/.
 */
async function automateSource(
  given: string,
  opts: { tracker: string; testCase?: string; testTool?: string },
): Promise<string> {
  const exists = fs.existsSync(insideDir(REPO_ROOT, given));
  if (exists || !isStoryId(given, opts.tracker)) {
    if (opts.testCase) throw new ConfigError('--test-case goes with a story id (SHOP-12), not a file.');
    return given;
  }
  const env = loadEnv();
  const fetched = await fetchStory(
    bugTracker({ tracker: opts.tracker, story: given }, env),
    given,
    REPO_ROOT,
  );
  console.log(`Story ${fetched.story.key}: ${fetched.story.title} (${fetched.story.url})`);
  if (fetched.warning) console.log(fetched.warning);
  if (!opts.testCase) {
    if (!fetched.gherkin) throw noTestCaseError(fetched.story);
    return fetched.file;
  }
  if (!opts.testTool) throw new ConfigError('--test-case needs --test-tool testrail, xray or zephyr.');
  const tc = await fetchTestCase(
    resultsAdapter({ to: opts.testTool, report: '' }, env),
    opts.testCase,
    REPO_ROOT,
  );
  if (tc.warning) console.log(tc.warning);
  return tc.file;
}

program
  .command('automate-approve')
  .description(
    'approve a spec that aiqa automate generated, ran and reviewed: write it as a patch and commit it on a new local automate/<id> branch (you push it)',
  )
  .argument('<id>', 'the test case id, as aiqa automate showed it')
  .option('--patch-only', 'write the patch and the pull-request text only, with no branch')
  .option(
    '--pr',
    'also push the branch to origin and open a pull request on github.com with the evidence pack (GITHUB_TOKEN); a dry run without --send',
  )
  .option('--base <branch>', 'with --pr: the branch the pull request goes into', 'main')
  .option('--send', 'with --pr: push and open it; without this both are printed and nothing is done')
  .action(async (id: string, opts: { patchOnly?: boolean; pr?: boolean; base: string; send?: boolean }) => {
    if (opts.pr && opts.patchOnly)
      throw new ConfigError('--pr needs the branch, so it does not go with --patch-only.');
    if (opts.send && !opts.pr) throw new ConfigError('--send goes with --pr.');
    const folder = insideDir(path.join(REPO_ROOT, '.aiqa', 'automate'), id);
    // A dry run of --pr makes no branch either, so running it again with --send still works.
    const approval = approveAutomation(REPO_ROOT, folder, {
      branch: !opts.patchOnly && !(opts.pr && !opts.send),
    });
    const shown = (f: string) => path.relative(REPO_ROOT, f);
    console.log(`Patch: ${shown(approval.patchFile)}`);
    console.log(`Pull-request text: ${shown(approval.descriptionFile)}`);
    if (opts.pr) {
      const branch = approval.branch ?? approvalBranch(id);
      if (!opts.send) console.log(`\nWould commit the spec on a new local branch ${branch}.`);
      const pr = await openApprovalPullRequest(
        REPO_ROOT,
        folder,
        { subject: approval.subject, branch },
        {
          base: opts.base,
          send: Boolean(opts.send),
          token: process.env.GITHUB_TOKEN,
        },
      );
      console.log(`\n${pr.lines.join('\n')}`);
      if (pr.url) console.log('Back to where you were: git switch -');
      return;
    }
    if (approval.branch)
      console.log(
        `\nCommitted on ${approval.branch}. Review it, then: git push -u origin ${approval.branch}  (and open the pull request with the text above).\nBack to where you were: git switch -`,
      );
    else console.log(`\nApply it when you are ready: git apply ${shown(approval.patchFile)}`);
  });

// Test-management results: Playwright's JSON report to TestRail, Xray or Zephyr Scale (Phase 12, I1).
const results = program.command('results').description('send test results to a test-management tool');

results
  .command('publish')
  .description(
    "record a Playwright JSON report's results against the cases its tests name (a dry run unless --send)",
  )
  .addOption(new Option('--to <tool>', 'where they go').choices([...RESULT_TARGETS]).makeOptionMandatory())
  .requiredOption('--report <file>', "Playwright's JSON report (reporter: [['json', { outputFile }]])")
  .option('--name <name>', 'what the run was, shown where the tool has a summary')
  .option('--run <id>', 'TestRail: the test run (12)')
  .option('--execution <key>', 'Xray: the test execution (SHOP-40)')
  .option(
    '--project <key>',
    'Xray or Zephyr: the project, for a new execution or a cycle key that does not name it',
  )
  .option('--plan <key>', 'Xray: the test plan a new execution joins')
  .option('--cycle <key>', 'Zephyr Scale: the test cycle (SHOP-R4)')
  .option('--send', 'send it; without this the request is printed and nothing is sent')
  .action(async (opts: PublishFlags) => {
    console.log(await publishResults(opts, loadEnv()));
  });

// Release readiness (Phase 12, I3): every gate's latest result and the release agent's note by its
// rules alone, so a pipeline step can stop a release. The web app's /release page shows the same.
program
  .command('release')
  .description('release readiness')
  .command('check')
  .description(
    "every gate's latest result (suites, quarantine, load SLOs, UX scorecard, mutation score, agent quality) and a go or no-go note; exit code 1 on no-go",
  )
  .option('--release <name>', 'what is being released, for the headline (default: the CI branch or tag)')
  .option('--history <dir>', 'run history folder', HISTORY_DIR)
  .option('--strict', 'count a gate with no result yet as open, so it blocks the release')
  .option('--max-age-days <days>', "a suite's newest run older than this is open, not passed", '7')
  .option('--json', 'print the gates and the note as JSON')
  .action(
    (opts: { release?: string; history: string; strict?: boolean; maxAgeDays: string; json?: boolean }) => {
      const { text, check } = runReleaseCheck({
        root: REPO_ROOT,
        historyDir: opts.history,
        release: opts.release,
        strict: opts.strict,
        maxAgeDays: opts.maxAgeDays,
        json: opts.json,
      });
      console.log(text);
      process.exitCode = check.exitCode;
    },
  );

// Run notifications (Phase 12, I3): the latest run to Slack, Teams and e-mail, a dry run unless --send.
program
  .command('notify')
  .description("send the latest recorded run's summary to Slack, Teams and e-mail (a dry run unless --send)")
  .option(
    '--suite <names>',
    'the suites whose latest runs are sent, comma separated, one message each (default: the latest run)',
  )
  .option('--to <channels>', 'slack, teams and email, comma separated (default: every configured one)')
  .option('--only-failures', 'send nothing when the run passed (for a CI step on failure)')
  .option('--report-url <url>', "where the report is; defaults to the CI run's page")
  .option('--since <time>', "only runs that started since then: this build's start (ISO time or ms)")
  .option('--history <dir>', 'the run history folder', HISTORY_DIR)
  .option('--send', 'send it; without this each message is printed and nothing is sent')
  .action(async (opts: NotifyFlags & { history: string }) => {
    console.log(await runNotify(opts, loadRuns(opts.history, 200), parseEnv(notifyEnv())));
  });

// Jira requirements memory (Phase 12, I2): stories and their acceptance criteria on this machine,
// and a pre-commit check that says which criteria a change touches and which have no test.
const jiraCommand = program
  .command('jira')
  .description('pull Jira stories into the requirements memory, and check commits against them');

jiraCommand
  .command('login')
  .description('keep your Jira API token in the OS secret store (Windows Credential Manager), not in .env')
  .action(async () => {
    console.log(await jiraLogin(await readToken(), loadEnv()));
  });

jiraCommand
  .command('logout')
  .description('remove the stored Jira token for this site and email')
  .action(async () => {
    console.log(await jiraLogout(loadEnv()));
  });

jiraCommand
  .command('pull')
  .description(`write a sprint's or an epic's stories to ${REQUIREMENTS_DIR} (git-ignored; reads only)`)
  .option('--sprint <id>', "the sprint's number")
  .option('--epic <key>', "the epic's key (SHOP-1)")
  .action(async (opts: { sprint?: string; epic?: string }) => {
    console.log(await pullRequirements(opts, loadEnv(), REPO_ROOT));
  });

jiraCommand
  .command('clear')
  .description('empty the requirements memory, or remove one story from it')
  .argument('[key]', 'one story (SHOP-12)')
  .action((key: string | undefined) => {
    const n = clearRecords(REPO_ROOT, key);
    console.log(`Removed ${n} ${n === 1 ? 'story' : 'stories'} from ${REQUIREMENTS_DIR}.`);
  });

jiraCommand
  .command('check')
  .description("the staged change against the pulled stories' acceptance criteria (warns, never fails)")
  .option('--staged', 'check the staged change (the only mode for now)')
  .action(() => {
    try {
      const report = checkRepository(REPO_ROOT);
      if (report) console.log(report);
    } catch (error) {
      // The check must never stop a commit.
      console.log(`Jira requirements check skipped: ${(error as Error).message}`);
    }
  });

const jiraHook = jiraCommand.command('hook').description('the pre-commit check for this clone');
jiraHook
  .command('install')
  .description('run the check before each commit in this clone')
  .action(() => console.log(setHook(REPO_ROOT, true)));
jiraHook
  .command('uninstall')
  .description('stop running it')
  .action(() => console.log(setHook(REPO_ROOT, false)));

// A Jira token kept by `aiqa jira login` stands in for JIRA_API_TOKEN when .env has none.
// login and logout skip it, so login can tell a token in .env from the stored one.
// --product narrows every command that reads the run history (loadRuns) to one product.
program.hook('preAction', (root) => {
  const name = (root.opts() as { product?: string }).product;
  if (name !== undefined) setProduct(name);
});

program.hook('preAction', async (_program, action) => {
  if (action.parent?.name() === 'jira' && ['login', 'logout'].includes(action.name())) return;
  if (await useStoredJiraToken(process.env)) resetEnvCache();
});

program.parseAsync().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
