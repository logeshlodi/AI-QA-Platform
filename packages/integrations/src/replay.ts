import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { z } from 'zod';

/**
 * A small server that answers with recorded responses, so every adapter is tested without a real
 * account (the same idea as the WireMock stubs in the stack). Each recording names the request it
 * answers: method, path, and optionally query values and text the body must contain. The first
 * recording that matches answers; a request no recording matches gets 501 and is kept in
 * `unmatched`, so a test can say what was missing.
 */
export const recordingSchema = z.object({
  name: z.string().min(1),
  request: z.object({
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    /** Exact path; `*` stands for one path segment (`/rest/api/3/issue/*`). */
    path: z.string().startsWith('/'),
    query: z.record(z.string(), z.string()).optional(),
    /** Each string must appear in the request body. */
    bodyIncludes: z.array(z.string()).optional(),
  }),
  response: z.object({
    status: z.number().int().min(100).max(599).default(200),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
  }),
});
export type Recording = z.infer<typeof recordingSchema>;

export interface ReceivedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: string;
  /** The recording that answered, or undefined when none matched. */
  recording?: string;
}

export interface ReplayServer {
  /** http://127.0.0.1:port */
  url: string;
  received: ReceivedRequest[];
  unmatched: ReceivedRequest[];
  close(): Promise<void>;
}

/** Every recording in a folder (and its subfolders): each .json file holds one or a list. */
export function loadRecordings(dir: string): Recording[] {
  const out: Recording[] = [];
  // The entry's type comes with the listing, so there is no separate check that could go stale.
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  );
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...loadRecordings(file));
    else if (entry.isFile() && entry.name.endsWith('.json')) {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
      const result = z.array(recordingSchema).safeParse(Array.isArray(raw) ? raw : [raw]);
      if (!result.success)
        throw new Error(
          `${file} is not a recording: ${result.error.issues.map((i) => i.message).join('; ')}`,
        );
      out.push(...result.data);
    }
  }
  return out;
}

function pathMatches(pattern: string, actual: string): boolean {
  const want = pattern.split('/');
  const got = actual.split('/');
  return want.length === got.length && want.every((part, i) => part === '*' || part === got[i]);
}

export function findRecording(
  recordings: readonly Recording[],
  request: ReceivedRequest,
): Recording | undefined {
  return recordings.find(
    (r) =>
      r.request.method === request.method &&
      pathMatches(r.request.path, request.path) &&
      Object.entries(r.request.query ?? {}).every(([k, v]) => request.query[k] === v) &&
      (r.request.bodyIncludes ?? []).every((text) => request.body.includes(text)),
  );
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** Starts the server on 127.0.0.1 (a free port unless one is given). */
export async function startReplay(recordings: readonly Recording[], port = 0): Promise<ReplayServer> {
  const received: ReceivedRequest[] = [];
  const unmatched: ReceivedRequest[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const request: ReceivedRequest = {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
        body: await readBody(req),
      };
      const match = findRecording(recordings, request);
      request.recording = match?.name;
      received.push(request);
      if (!match) {
        unmatched.push(request);
        res.writeHead(501, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: `no recording for ${request.method} ${request.path}` }));
        return;
      }
      const { status, headers, body } = match.response;
      const isText = typeof body === 'string';
      res.writeHead(status, {
        'content-type': isText ? 'text/plain' : 'application/json',
        ...headers,
      });
      res.end(body === undefined ? '' : isText ? body : JSON.stringify(body));
    })();
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const { port: actual } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${actual}`,
    received,
    unmatched,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
