#!/usr/bin/env node
// Proves one request can be followed end to end in the Kubernetes stack: it sends the order service a
// request with its own x-request-id and W3C traceparent, then asks Grafana (anonymous viewer) for the
// log line in Loki that carries the request id, and for the trace in Tempo with that trace id. This is
// what the Loki and Tempo links in the Allure report open.
//
//   pnpm k8s:trace                   against the kind cluster (order service :30088, Grafana :30300)
//   node scripts/k8s-trace.mjs --service <url> --grafana <url> --timeout 90
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const hex = (n) => randomBytes(n).toString('hex');

/** A request id and trace id like the tests send, marked so they are easy to find. */
export const newProbe = () => ({ requestId: `aiqa-trace-check-${hex(6)}`, traceId: hex(16), spanId: hex(8) });

/** Grafana's data-source proxy URLs for the Loki query and the Tempo trace. */
export function grafanaUrls(grafana, probe, nowMs = Date.now()) {
  const base = grafana.replace(/\/$/, '');
  const query = encodeURIComponent(`{app="order-service"} |= "${probe.requestId}"`);
  const startNs = `${(nowMs - 15 * 60_000) * 1e6}`;
  return {
    loki: `${base}/api/datasources/proxy/uid/loki/loki/api/v1/query_range?query=${query}&limit=20&start=${startNs}`,
    tempo: `${base}/api/datasources/proxy/uid/tempo/api/traces/${probe.traceId}`,
  };
}

/** The log lines in a Loki query_range answer. */
export const lokiLines = (body) =>
  (body?.data?.result ?? []).flatMap((s) => (s.values ?? []).map((v) => v[1]));

/** The span names in a Tempo trace answer (OTLP JSON: batches or resourceSpans). */
export const tempoSpans = (body) =>
  (body?.batches ?? body?.resourceSpans ?? []).flatMap((b) =>
    (b.scopeSpans ?? b.instrumentationLibrarySpans ?? []).flatMap((s) => (s.spans ?? []).map((x) => x.name)),
  );

async function poll(what, fn, timeoutMs) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const found = await fn().catch(() => undefined);
    if (found?.length) return found;
    if (Date.now() > until) throw new Error(`${what}: nothing found within ${timeoutMs / 1000} s`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

export async function traceCheck({
  service = 'http://localhost:30088',
  grafana = 'http://localhost:30300',
  timeoutMs = 90_000,
} = {}) {
  const probe = newProbe();
  const res = await fetch(`${service.replace(/\/$/, '')}/orders/00000000-0000-4000-8000-000000000000`, {
    headers: { 'x-request-id': probe.requestId, traceparent: `00-${probe.traceId}-${probe.spanId}-01` },
  });
  if (res.headers.get('x-request-id') !== probe.requestId)
    throw new Error(`the order service did not return the request id (status ${res.status})`);
  console.log(`> request ${probe.requestId}, trace ${probe.traceId}: ${res.status}, request id returned`);
  const urls = grafanaUrls(grafana, probe);
  const lines = await poll('Loki', async () => lokiLines(await (await fetch(urls.loki)).json()), timeoutMs);
  // A log line is outside data: control characters are replaced so it cannot forge terminal output.
  const sample = lines[0].slice(0, 160).replace(/[\u0000-\u001f\u007f]/g, ' ');
  console.log(`> Loki: ${lines.length} line(s) with the request id, e.g. ${sample}`);
  const spans = await poll(
    'Tempo',
    async () => tempoSpans(await (await fetch(urls.tempo)).json()),
    timeoutMs,
  );
  console.log(
    `> Tempo: trace ${probe.traceId} with ${spans.length} span(s): ${[...new Set(spans)].slice(0, 5).join(', ')}`,
  );
  return { probe, lines, spans };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  traceCheck({
    service: flag('--service'),
    grafana: flag('--grafana'),
    timeoutMs: Number(flag('--timeout') ?? 90) * 1000,
  })
    .then(() => console.log('k8s:trace: one request followed from the service to Loki and Tempo.'))
    .catch((e) => {
      console.error(`k8s:trace: ${e.message}`);
      process.exit(1);
    });
}
