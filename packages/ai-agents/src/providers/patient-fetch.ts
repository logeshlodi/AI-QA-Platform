// A fetch for a local model that may think for many minutes before its first byte. Node's own fetch
// gives up after 300 seconds without a reply, whatever AGENT_TIMEOUT_MS says, and the AI SDK then sends
// the same request again: on 29 Dec 2026 one slow answer cost ten minutes that way. This one waits
// until the caller's signal ends it.
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';

/** Only what a JSON API needs: a method, headers, a text body and an abort signal. */
export const patientFetch: typeof fetch = async (input, init) => {
  // Request reads every form a caller may use (URL, text, headers object) into one shape.
  const request = new Request(input, init);
  const body = await request.text();
  const { request: send } = request.url.startsWith('https:') ? https : http;
  return new Promise<Response>((resolve, reject) => {
    const outgoing = send(
      request.url,
      {
        method: request.method,
        headers: Object.fromEntries(request.headers),
        signal: request.signal,
      },
      (reply) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(reply.headers))
          if (value !== undefined) headers.set(name, String(value));
        const status = reply.statusCode ?? 502;
        // These statuses have no body, and Response refuses one for them.
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) reply.resume();
        const content = empty ? null : (Readable.toWeb(reply) as ReadableStream<Uint8Array>);
        resolve(new Response(content, { status, statusText: reply.statusMessage, headers }));
      },
    );
    // An abort is reported as the signal's own reason (a TimeoutError), as Node's fetch does.
    outgoing.on('error', (error) => reject(request.signal.aborted ? request.signal.reason : error));
    outgoing.end(body);
  });
};
