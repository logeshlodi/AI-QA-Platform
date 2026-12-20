/**
 * Live progress for pages that show work the CLI is doing (Phase 12, I8): a server-sent events stream
 * that reads the files the work writes, once a second, and sends an event each time what it read
 * changed. The page refreshes itself on each event, so what is drawn is the page's own server render;
 * the stream carries only a fingerprint of the progress, never file contents.
 * The stream ends when the work is done, or after `maxMs` (a tab left open does not poll for ever).
 */

export interface ProgressSource<T> {
  /** What the work looks like now; undefined when there is nothing to show (no run, no folder). */
  read(): T | undefined;
  /** True when the work has finished and no more events will come. */
  done(snapshot: T | undefined): boolean;
}

export interface StreamOptions {
  intervalMs?: number;
  /** A comment line every so often, so a proxy does not close a quiet stream. */
  heartbeatMs?: number;
  maxMs?: number;
  signal?: AbortSignal;
}

/** One server-sent event. A data line never holds a newline: JSON on one line. */
export const sseFrame = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** The stream itself: `progress` on every change (the first read included), `end` once at the end. */
export function progressStream<T>(
  source: ProgressSource<T>,
  options: StreamOptions = {},
): ReadableStream<Uint8Array> {
  const { intervalMs = 1000, heartbeatMs = 15_000, maxMs = 15 * 60_000, signal } = options;
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const started = Date.now();
      let last: string | undefined;
      let quietSince = Date.now();
      let closed = false;
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const close = (reason: string) => {
        if (closed) return;
        closed = true;
        stop();
        send(sseFrame('end', { reason }));
        controller.close();
      };
      const tick = () => {
        if (closed) return;
        if (signal?.aborted) {
          closed = true;
          stop();
          controller.close();
          return;
        }
        let snapshot: T | undefined;
        try {
          snapshot = source.read();
        } catch {
          // A file caught mid-write reads as no change; the next tick reads it whole.
          return;
        }
        const now = JSON.stringify(snapshot ?? null);
        if (now !== last) {
          last = now;
          quietSince = Date.now();
          send(sseFrame('progress', snapshot ?? null));
        } else if (Date.now() - quietSince >= heartbeatMs) {
          quietSince = Date.now();
          send(': still here\n\n');
        }
        if (source.done(snapshot)) close('done');
        else if (Date.now() - started >= maxMs) close('timeout');
      };
      tick();
      if (!closed) timer = setInterval(tick, intervalMs);
    },
    cancel() {
      stop();
    },
  });
}

/** The response headers a stream needs: no caching, and no buffering by a proxy in front of the app. */
export const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};
