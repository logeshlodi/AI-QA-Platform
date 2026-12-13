import { z } from 'zod';

/**
 * A small client for WireMock's admin API (https://wiremock.org/docs/standalone/admin-api-reference/),
 * enough for a spec to give WireMock answers and read back what it was sent. Each spec puts its own
 * id in the URL path, so stubs and requests from specs running at the same time never mix.
 */

const loggedRequest = z.object({
  url: z.string(),
  method: z.string(),
  headers: z.record(z.string(), z.unknown()),
  body: z.string(),
  /** When WireMock received it, in ms since the epoch. */
  loggedDate: z.number(),
});
export type LoggedRequest = z.infer<typeof loggedRequest>;

const found = z.object({ requests: z.array(loggedRequest) });
const created = z.object({ id: z.string() });
const recorded = z.object({
  mappings: z.array(
    z.object({
      id: z.string(),
      request: z.object({ url: z.string().optional(), urlPath: z.string().optional() }),
    }),
  ),
});

/** One answer: a status, or a fault such as a reset connection (WireMock's names). */
export type StubResponse =
  | { status: number; body?: string; headers?: Record<string, string> }
  | { fault: 'CONNECTION_RESET_BY_PEER' | 'EMPTY_RESPONSE' | 'MALFORMED_RESPONSE_CHUNK' };

export interface Stub {
  method: string;
  urlPath: string;
  response: StubResponse;
  /** A scenario steps through answers: the stub applies in `state` and moves it on to `next`. */
  scenario?: { name: string; state: string; next?: string };
  /** Applies only to requests whose body contains this text (e.g. one order's id). */
  bodyContains?: string;
  /** 1 wins over 5 (WireMock's default) wins over 10; equal priorities go to the newest stub. */
  priority?: number;
}

export class WireMock {
  constructor(private readonly baseUrl: string) {}

  async isUp(): Promise<boolean> {
    try {
      return (await fetch(`${this.baseUrl}/__admin/health`)).ok;
    } catch {
      return false;
    }
  }

  /** Adds a stub and returns its id, for `remove`. */
  async stub({ method, urlPath, response, scenario, bodyContains, priority }: Stub): Promise<string> {
    const body = {
      request: { method, urlPath, ...(bodyContains && { bodyPatterns: [{ contains: bodyContains }] }) },
      response,
      ...(priority !== undefined && { priority }),
      ...(scenario && {
        scenarioName: scenario.name,
        requiredScenarioState: scenario.state,
        ...(scenario.next && { newScenarioState: scenario.next }),
      }),
    };
    const res = await fetch(`${this.baseUrl}/__admin/mappings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status !== 201) throw new Error(`WireMock refused the stub: ${res.status} ${await res.text()}`);
    return created.parse(await res.json()).id;
  }

  async remove(id: string): Promise<void> {
    await fetch(`${this.baseUrl}/__admin/mappings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** Every request WireMock received for this method and path, oldest first. */
  async received(method: string, urlPath: string): Promise<LoggedRequest[]> {
    const res = await fetch(`${this.baseUrl}/__admin/requests/find`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method, urlPath }),
    });
    if (!res.ok) throw new Error(`WireMock request search failed: ${res.status}`);
    return found.parse(await res.json()).requests;
  }

  /**
   * Records what WireMock proxies to `targetBaseUrl` until `stopRecording`, which returns the stubs it
   * made. They are kept in memory only (`persist: false`): the stack mounts the mapping files read-only.
   */
  async startRecording(targetBaseUrl: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/__admin/recordings/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetBaseUrl, persist: false, repeatsAsScenarios: false }),
    });
    if (!res.ok) throw new Error(`WireMock would not start recording: ${res.status} ${await res.text()}`);
  }

  async stopRecording(): Promise<{ id: string; urlPath: string }[]> {
    const res = await fetch(`${this.baseUrl}/__admin/recordings/stop`, { method: 'POST' });
    if (!res.ok) throw new Error(`WireMock would not stop recording: ${res.status} ${await res.text()}`);
    return recorded
      .parse(await res.json())
      .mappings.map((m) => ({ id: m.id, urlPath: m.request.url ?? m.request.urlPath ?? '' }));
  }
}

/** A header's value from a logged request, whatever case WireMock kept its name in. */
export function header(request: LoggedRequest, name: string): string | undefined {
  const entry = Object.entries(request.headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  const value: unknown = entry?.[1];
  // WireMock logs a header as a string, or as { values: [...] } when it came more than once.
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String).join(', ');
  return undefined;
}
