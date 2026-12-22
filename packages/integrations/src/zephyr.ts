// The Zephyr adapter: reads test cases and records a run's results through Zephyr's API.
import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { htmlToText } from './html';
import { IntegrationClient, type ClientOptions, type IntegrationRequest, type Outcome } from './http';
import type { ServiceSettings } from './settings';
import {
  runResultsSchema,
  type ManagedTestCase,
  type Published,
  type ResultStatus,
  type RunResults,
  type TestManagementAdapter,
} from './test-management';

/**
 * Zephyr Scale Cloud through its API v2: read a test case and its steps, and record a run's results
 * as test executions in a test cycle, one request per result, since that is how the API takes them.
 * Zephyr keeps a case's precondition and steps as HTML; they come back as text.
 */
export interface ZephyrOptions extends Omit<ClientOptions, 'send'> {
  /** The Jira project the cases and the cycle belong to (SHOP). */
  projectKey?: string;
  /** The test cycle results go to (SHOP-R4). */
  testCycleKey?: string;
  /** Zephyr's status names, when a project renamed the built-in ones. */
  statuses?: Partial<Record<ResultStatus, string>>;
  send?: boolean;
}

const STATUS: Record<ResultStatus, string> = {
  passed: 'Pass',
  failed: 'Fail',
  blocked: 'Blocked',
  skipped: 'Not Executed',
};

const CASE_KEY = /^([A-Z][A-Z0-9_]*)-T\d+$/;

const text = z.string().nullish();
const caseSchema = z.object({ key: z.string(), name: z.string(), precondition: text }).loose();
const stepsSchema = z
  .object({
    values: z.array(
      z
        .object({ inline: z.object({ description: text, testData: text, expectedResult: text }).nullish() })
        .loose(),
    ),
  })
  .loose();
const executionSchema = z.object({ id: z.number().int(), self: z.url().optional() }).loose();

function caseKey(id: string): string {
  const key = id.trim();
  if (!CASE_KEY.test(key)) throw new ConfigError(`zephyr: ${id} is not a test case key (PROJ-T12).`);
  return key;
}

const lines = (html: string | null | undefined) =>
  htmlToText(html)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export class ZephyrAdapter implements TestManagementAdapter {
  readonly name = 'zephyr';
  private readonly client: IntegrationClient;

  constructor(
    settings: ServiceSettings,
    private readonly options: ZephyrOptions,
  ) {
    if (settings.name !== 'zephyr')
      throw new ConfigError(`ZephyrAdapter needs the zephyr settings, not ${settings.name}.`);
    this.client = new IntegrationClient(settings, options);
  }

  async readTestCase(id: string): Promise<ManagedTestCase> {
    const key = caseKey(id);
    const found = await this.client.request({ method: 'GET', path: `/testcases/${key}` }, caseSchema);
    const steps = await this.client.request(
      { method: 'GET', path: `/testcases/${key}/teststeps`, query: { maxResults: '100' } },
      stepsSchema,
    );
    if (!found.sent || !steps.sent) throw new Error('zephyr: a read is always sent');
    return {
      id: found.data.key,
      title: found.data.name,
      preconditions: lines(found.data.precondition),
      steps: steps.data.values
        .map((s) => s.inline)
        .filter((s) => htmlToText(s?.description).trim())
        .map((s) => {
          const data = htmlToText(s?.testData).trim();
          const expected = htmlToText(s?.expectedResult).trim();
          return {
            action: htmlToText(s?.description).trim(),
            ...(data ? { data } : {}),
            ...(expected ? { expected } : {}),
          };
        }),
    };
  }

  async publishResults(run: RunResults): Promise<Outcome<Published>> {
    const { results } = runResultsSchema.parse(run);
    const { testCycleKey } = this.options;
    if (!testCycleKey) throw new ConfigError('zephyr: name the test cycle to publish to (--cycle SHOP-R4).');
    const projectKey = this.options.projectKey ?? /^([A-Z][A-Z0-9_]*)-R\d+$/.exec(testCycleKey)?.[1];
    if (!projectKey) throw new ConfigError(`zephyr: name the project for test cycle ${testCycleKey}.`);
    const status = { ...STATUS, ...this.options.statuses };
    const requests: IntegrationRequest[] = results.map((r) => ({
      method: 'POST',
      path: '/testexecutions',
      body: {
        projectKey,
        testCaseKey: caseKey(r.caseId),
        testCycleKey,
        statusName: status[r.status],
        comment: r.comment,
        executionTime: r.durationMs,
      },
    }));
    if (!this.options.send) {
      const [first, ...rest] = requests.map((r) => this.client.plan(r));
      return { sent: false, request: { ...first!, ...(rest.length ? { followedBy: rest } : {}) } };
    }
    let lastStatus = 0;
    for (const [i, request] of requests.entries()) {
      const outcome = await this.client.request(request, executionSchema).catch((error: unknown) => {
        if (i === 0) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`zephyr: recorded ${i} of ${requests.length} results, then: ${reason}`, {
          cause: error,
        });
      });
      if (!outcome.sent) throw new Error('zephyr: the results were not sent');
      lastStatus = outcome.status;
    }
    return { sent: true, status: lastStatus, data: { count: results.length, target: testCycleKey } };
  }
}
