// The Xray adapter: reads test cases and records a run's results through Xray's API.
import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { IntegrationClient, IntegrationHttpError, type ClientOptions, type Outcome } from './http';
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
 * Xray Cloud through its API v2: sign in with the API key's id and secret for a token, read a test
 * (GraphQL, the only way Xray Cloud gives a test's steps), and import a run's results into a test
 * execution, a new one or the one named. A dry run signs in to nothing.
 */
export interface XrayOptions extends Omit<ClientOptions, 'send'> {
  /** Results go into this test execution; without it, Xray creates one in `projectKey`. */
  testExecutionKey?: string;
  projectKey?: string;
  /** A new execution is added to this test plan. */
  testPlanKey?: string;
  /** Xray's status names, when a project renamed the built-in ones. */
  statuses?: Partial<Record<ResultStatus, string>>;
  send?: boolean;
}

const STATUS: Record<ResultStatus, string> = {
  passed: 'PASSED',
  failed: 'FAILED',
  blocked: 'ABORTED',
  skipped: 'TODO',
};

const TEST_QUERY = `query ($jql: String) {
  getTests(jql: $jql, limit: 1) {
    results {
      issueId
      jira(fields: ["key", "summary"])
      steps { action data result }
      preconditions(limit: 10) { results { definition } }
    }
  }
}`;

const text = z.string().nullish();
const graphqlSchema = z.object({
  data: z
    .object({
      getTests: z.object({
        results: z.array(
          z.object({
            issueId: z.string(),
            jira: z.object({ key: z.string(), summary: z.string() }).loose(),
            steps: z.array(z.object({ action: text, data: text, result: text })).nullish(),
            preconditions: z.object({ results: z.array(z.object({ definition: text })) }).nullish(),
          }),
        ),
      }),
    })
    .nullish(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});
const importedSchema = z.object({ id: z.string(), key: z.string(), self: z.url().optional() });

export class XrayAdapter implements TestManagementAdapter {
  readonly name = 'xray';
  private readonly client: IntegrationClient;
  private signedIn?: Promise<IntegrationClient>;

  constructor(
    private readonly settings: ServiceSettings,
    private readonly options: XrayOptions,
  ) {
    if (settings.name !== 'xray' || !settings.signIn)
      throw new ConfigError(`XrayAdapter needs the xray settings, not ${settings.name}.`);
    this.client = new IntegrationClient(settings, options);
  }

  /** A client that carries the token, asked for once; the token is masked like the secret. */
  private session(): Promise<IntegrationClient> {
    this.signedIn ??= (async () => {
      const outcome = await this.client.request(
        {
          method: 'POST',
          path: '/api/v2/authenticate',
          readOnly: true,
          body: this.settings.signIn,
        },
        z.string().min(1),
      );
      if (!outcome.sent) throw new Error('xray: signing in is always sent');
      const token = outcome.data;
      const settings: ServiceSettings = {
        ...this.settings,
        headers: { ...this.settings.headers, authorization: `Bearer ${token}` },
        secrets: [...this.settings.secrets, token],
      };
      return new IntegrationClient(settings, this.options);
    })();
    return this.signedIn;
  }

  async readTestCase(key: string): Promise<ManagedTestCase> {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key))
      throw new ConfigError(`xray: ${key} is not a test key (PROJ-12).`);
    const client = await this.session();
    const outcome = await client.request(
      {
        method: 'POST',
        path: '/api/v2/graphql',
        readOnly: true,
        body: { query: TEST_QUERY, variables: { jql: `key = ${key}` } },
      },
      graphqlSchema,
    );
    if (!outcome.sent) throw new Error('xray: a read is always sent');
    const { data, errors } = outcome.data;
    if (errors?.length)
      throw new IntegrationHttpError(
        'xray',
        outcome.status,
        `xray: ${errors.map((e) => e.message).join('; ')}`,
      );
    const test = data?.getTests.results[0];
    if (!test) throw new IntegrationHttpError('xray', 404, `xray: no test ${key}`);
    return {
      id: test.jira.key,
      title: test.jira.summary,
      preconditions: (test.preconditions?.results ?? [])
        .map((p) => p.definition?.trim() ?? '')
        .filter(Boolean),
      steps: (test.steps ?? [])
        .filter((s) => s.action?.trim())
        .map((s) => ({
          action: s.action!.trim(),
          ...(s.data?.trim() ? { data: s.data.trim() } : {}),
          ...(s.result?.trim() ? { expected: s.result.trim() } : {}),
        })),
    };
  }

  async publishResults(run: RunResults): Promise<Outcome<Published>> {
    const { name, results } = runResultsSchema.parse(run);
    const { testExecutionKey, projectKey, testPlanKey } = this.options;
    if (!testExecutionKey && !projectKey)
      throw new ConfigError(
        'xray: name the test execution (--execution PROJ-20) or the project for a new one.',
      );
    const status = { ...STATUS, ...this.options.statuses };
    const request = {
      method: 'POST' as const,
      path: '/api/v2/import/execution',
      body: {
        ...(testExecutionKey ? { testExecutionKey } : {}),
        info: {
          summary: name,
          ...(projectKey ? { project: projectKey } : {}),
          ...(testPlanKey ? { testPlanKey } : {}),
        },
        tests: results.map((r) => ({ testKey: r.caseId, status: status[r.status], comment: r.comment })),
      },
    };
    if (!this.options.send)
      // Shown with the header the token would go in; nothing is signed in to for a dry run.
      return { sent: false, request: this.client.plan({ ...request, headers: { authorization: 'Bearer' } }) };
    const outcome = await (await this.session()).request(request, importedSchema);
    if (!outcome.sent) throw new Error('xray: the results were not sent');
    const { key, self } = outcome.data;
    return {
      sent: true,
      status: outcome.status,
      data: {
        count: results.length,
        target: key,
        ...(self ? { url: `${new URL(self).origin}/browse/${key}` } : {}),
      },
    };
  }
}
