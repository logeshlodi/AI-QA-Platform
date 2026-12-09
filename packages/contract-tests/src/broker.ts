import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * A small client for the Pact Broker's HTTP API: the place contracts are shared between teams, and
 * the record of which versions of which services were verified against each other and deployed where.
 *
 *   publish        the consumer's pacts, tagged with its version (the git commit) and branch
 *   (verify)       the provider pulls the pacts from the broker and posts its results back
 *                  (the Pact Verifier does that itself, given pactBrokerUrl)
 *   can-i-deploy   asks the broker whether a version is compatible with everything already in an
 *                  environment: the gate before a deploy
 *   record         tells the broker a version is now deployed, so the next can-i-deploy checks it
 *
 * The broker runs in the stack (`--profile contracts`, port 9292). Errors say the call, the status
 * and the start of the body.
 */

const environmentList = z.object({
  _embedded: z.object({ environments: z.array(z.object({ uuid: z.string(), name: z.string() })) }).optional(),
});
const environment = z.object({ uuid: z.string(), name: z.string() });

export const canIDeployAnswer = z.object({
  summary: z.object({
    deployable: z.boolean().nullable(),
    reason: z.string(),
    success: z.number().optional(),
    failed: z.number().optional(),
    unknown: z.number().optional(),
  }),
  matrix: z
    .array(
      z.object({
        consumer: z.object({
          name: z.string(),
          version: z.object({ number: z.string() }).nullable().optional(),
        }),
        provider: z.object({
          name: z.string(),
          version: z.object({ number: z.string() }).nullable().optional(),
        }),
        verificationResult: z.object({ success: z.boolean() }).nullable().optional(),
      }),
    )
    .default([]),
});
export type CanIDeployAnswer = z.infer<typeof canIDeployAnswer>;

export interface PactToPublish {
  consumer: string;
  provider: string;
  file: string;
}

export class PactBroker {
  constructor(readonly baseUrl: string) {}

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method,
      headers: { accept: 'application/hal+json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`PactBroker ${method} ${path} → ${response.status}: ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as unknown) : undefined;
  }

  /** Whether the broker answers at all (its heartbeat). */
  async isUp(): Promise<boolean> {
    return fetch(new URL('/diagnostic/status/heartbeat', this.baseUrl)).then(
      (r) => r.ok,
      () => false,
    );
  }

  /** Publishes one consumer version's pacts in one call (the broker's /contracts/publish). */
  async publish(consumerVersion: string, branch: string, pacts: PactToPublish[]): Promise<void> {
    const consumers = new Set(pacts.map((p) => p.consumer));
    for (const consumer of consumers) {
      await this.call('POST', '/contracts/publish', {
        pacticipantName: consumer,
        pacticipantVersionNumber: consumerVersion,
        branch,
        contracts: pacts
          .filter((p) => p.consumer === consumer)
          .map((p) => ({
            consumerName: p.consumer,
            providerName: p.provider,
            specification: 'pact',
            contentType: 'application/json',
            content: Buffer.from(readFileSync(p.file)).toString('base64'),
          })),
      });
    }
  }

  /** The environment's id, creating the environment the first time it is named. */
  async environment(name: string, production = false): Promise<string> {
    const list = environmentList.parse(await this.call('GET', '/environments'));
    const found = list._embedded?.environments.find((e) => e.name === name);
    if (found) return found.uuid;
    const created = environment.parse(
      await this.call('POST', '/environments', { name, displayName: name, production }),
    );
    return created.uuid;
  }

  /** Whether `pacticipant` at `version` may go to `environment`, with the broker's reasons. */
  async canIDeploy(pacticipant: string, version: string, environmentName: string): Promise<CanIDeployAnswer> {
    const query = new URLSearchParams({ pacticipant, version, environment: environmentName });
    return canIDeployAnswer.parse(await this.call('GET', `/can-i-deploy?${query}`));
  }

  /** Records that `pacticipant` at `version` is now deployed to `environment`. */
  async recordDeployment(pacticipant: string, version: string, environmentName: string): Promise<void> {
    const uuid = await this.environment(environmentName);
    await this.call(
      'POST',
      `/pacticipants/${encodeURIComponent(pacticipant)}/versions/${encodeURIComponent(version)}/deployed-versions/environment/${uuid}`,
      {},
    );
  }
}

/** One line per pair the broker looked at, for a CI log: who, which versions, verified or not. */
export function formatCanIDeploy(
  pacticipant: string,
  version: string,
  env: string,
  answer: CanIDeployAnswer,
): string {
  const verdict = answer.summary.deployable ? 'yes' : 'NO';
  const lines = [`can ${pacticipant} ${version} be deployed to ${env}? ${verdict}: ${answer.summary.reason}`];
  for (const row of answer.matrix) {
    const result = row.verificationResult
      ? row.verificationResult.success
        ? 'verified'
        : 'FAILED'
      : 'not verified';
    lines.push(
      `  ${row.consumer.name} ${row.consumer.version?.number ?? '?'} -> ${row.provider.name} ${row.provider.version?.number ?? '?'}: ${result}`,
    );
  }
  return lines.join('\n');
}
