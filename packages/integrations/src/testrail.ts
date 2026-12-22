// The TestRail adapter: reads test cases and records a run's results through TestRail's API.
import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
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
 * TestRail through API v2: read a test case, and add a run's results to a test run. TestRail's API
 * path goes in the query string (`index.php?/api/v2/get_case/1`), which is how every request here is
 * written. TestRail cannot set a result back to Untested, so skipped tests send nothing.
 */
export interface TestRailOptions extends Omit<ClientOptions, 'send'> {
  /** The test run results go to (12 for R12). Needed only to publish. */
  runId?: number;
  send?: boolean;
}

/** TestRail's built-in status ids. */
const STATUS_ID: Record<Exclude<ResultStatus, 'skipped'>, number> = { passed: 1, blocked: 2, failed: 5 };

const text = z.string().nullish();
const caseSchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    custom_preconds: text,
    custom_steps: text,
    custom_expected: text,
    custom_steps_separated: z
      .array(z.object({ content: text, expected: text, additional_info: text }).loose())
      .nullish(),
  })
  .loose();
const resultsSchema = z.array(z.object({ id: z.number().int() }).loose());

/** 1m 5s, as TestRail writes elapsed time; at least 1s, which is the least it takes. */
export function elapsed(ms: number): string {
  let seconds = Math.max(1, Math.round(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  seconds -= hours * 3600;
  const minutes = Math.floor(seconds / 60);
  seconds -= minutes * 60;
  return [hours && `${hours}h`, minutes && `${minutes}m`, seconds && `${seconds}s`].filter(Boolean).join(' ');
}

function caseNumber(id: string): string {
  const match = /^C?(\d+)$/i.exec(id.trim());
  if (!match) throw new ConfigError(`testrail: ${id} is not a case id (C123).`);
  return match[1] as string;
}

const lines = (value: string | null | undefined) =>
  (value ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export class TestRailAdapter implements TestManagementAdapter {
  readonly name = 'testrail';
  private readonly client: IntegrationClient;

  constructor(
    private readonly settings: ServiceSettings,
    private readonly options: TestRailOptions,
  ) {
    if (settings.name !== 'testrail')
      throw new ConfigError(`TestRailAdapter needs the testrail settings, not ${settings.name}.`);
    this.client = new IntegrationClient(settings, options);
  }

  private page(path: string): string {
    return `${this.settings.baseUrl.toString().replace(/\/$/, '')}/index.php?${path}`;
  }

  async readTestCase(id: string): Promise<ManagedTestCase> {
    const number = caseNumber(id);
    const outcome = await this.client.request(
      { method: 'GET', path: `/index.php?/api/v2/get_case/${number}` },
      caseSchema,
    );
    if (!outcome.sent) throw new Error('testrail: a read is always sent');
    const found = outcome.data;
    // "Test Case (Steps)" keeps steps apart; "Test Case (Text)" has one steps and one expected field.
    const separated = (found.custom_steps_separated ?? []).filter((s) => s.content?.trim());
    const steps = separated.length
      ? separated.map((s) => ({
          action: s.content!.trim(),
          ...(s.additional_info?.trim() ? { data: s.additional_info.trim() } : {}),
          ...(s.expected?.trim() ? { expected: s.expected.trim() } : {}),
        }))
      : lines(found.custom_steps).map((action, i, all) => ({
          action,
          ...(i === all.length - 1 && found.custom_expected?.trim()
            ? { expected: found.custom_expected.trim() }
            : {}),
        }));
    return {
      id: `C${found.id}`,
      title: found.title,
      preconditions: lines(found.custom_preconds),
      steps,
      url: this.page(`/cases/view/${found.id}`),
    };
  }

  async publishResults(run: RunResults): Promise<Outcome<Published>> {
    const { results } = runResultsSchema.parse(run);
    const runId = this.options.runId;
    if (!runId) throw new ConfigError('testrail: name the test run to publish to (--run 12).');
    const sendable = results.filter((r) => r.status !== 'skipped');
    if (!sendable.length)
      throw new ConfigError('testrail: every result was skipped, so there is nothing to send.');
    const request: IntegrationRequest = {
      method: 'POST',
      path: `/index.php?/api/v2/add_results_for_cases/${runId}`,
      body: {
        results: sendable.map((r) => ({
          case_id: Number(caseNumber(r.caseId)),
          status_id: STATUS_ID[r.status as Exclude<ResultStatus, 'skipped'>],
          comment: r.comment,
          elapsed: elapsed(r.durationMs),
        })),
      },
    };
    const outcome = await this.client.request(request, resultsSchema);
    if (!outcome.sent) return outcome;
    return {
      sent: true,
      status: outcome.status,
      data: { count: outcome.data.length, target: `R${runId}`, url: this.page(`/runs/view/${runId}`) },
    };
  }
}
