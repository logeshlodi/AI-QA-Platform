import fs from 'node:fs';
import { readZip } from './zip';

/** What a failed test's Playwright trace says happened, small enough for a triage prompt and note. */
export interface TraceSummary {
  actions: number;
  /** The action that failed, with its locator or URL and the error it raised. */
  failedAction?: { name: string; target?: string; error: string };
  /** The last actions before the end, oldest first. */
  lastActions: string[];
  /** console.error and uncaught page errors, first 5. */
  consoleErrors: string[];
  /** Requests that failed or answered 4xx/5xx, first 5. */
  failedRequests: { method: string; url: string; status: number | string }[];
}

interface TraceEvent {
  type: string;
  callId?: string;
  apiName?: string;
  title?: string;
  class?: string;
  method?: string;
  params?: { selector?: string; url?: string };
  error?: { message?: string; error?: { message?: string } };
  messageType?: string;
  text?: string;
}

interface NetworkEvent {
  type: string;
  snapshot?: {
    request?: { method?: string; url?: string };
    response?: { status?: number; _failureText?: string };
  };
}

const lines = <T>(text = ''): T[] =>
  text
    .split('\n')
    .filter((l) => l.trim().startsWith('{'))
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as T];
      } catch {
        return [];
      }
    });

const firstLine = (s = '') =>
  s
    .replace(/\u001b\[[0-9;]*m/g, '')
    .trim()
    .split('\n')[0]!
    .slice(0, 200);

/** Summarises the text of a trace's event files (trace.trace and trace.network, possibly several). */
export function summariseTrace(traceText: string, networkText = ''): TraceSummary {
  const events = lines<TraceEvent>(traceText);
  const before = new Map<string, TraceEvent>();
  const names: string[] = [];
  let failedAction: TraceSummary['failedAction'];
  for (const e of events) {
    if (e.type === 'before' && e.callId) {
      before.set(e.callId, e);
      const name = e.title ?? e.apiName ?? `${e.class ?? ''}.${e.method ?? ''}`;
      // Internal plumbing (tracing, context setup) is not something the test did.
      if (!/^(Tracing|BrowserContext\.(newPage|close)|tracing)/.test(name)) names.push(name);
    }
    if (e.type === 'after' && e.callId && e.error && !failedAction) {
      const b = before.get(e.callId);
      const name = b?.title ?? b?.apiName ?? `${b?.class ?? ''}.${b?.method ?? ''}`;
      failedAction = {
        name,
        ...(b?.params?.selector || b?.params?.url ? { target: b.params.selector ?? b.params.url } : {}),
        error: firstLine(e.error.error?.message ?? e.error.message),
      };
    }
  }
  const consoleErrors = events
    .filter((e) => (e.type === 'console' && e.messageType === 'error') || e.type === 'pageError')
    .map((e) => firstLine(e.text ?? e.error?.error?.message ?? e.error?.message))
    .filter(Boolean)
    .slice(0, 5);
  const failedRequests = lines<NetworkEvent>(networkText)
    .filter((n) => n.type === 'resource-snapshot' && n.snapshot)
    .map((n) => ({
      method: n.snapshot!.request?.method ?? 'GET',
      url: (n.snapshot!.request?.url ?? '').slice(0, 160),
      status: n.snapshot!.response?._failureText ?? n.snapshot!.response?.status ?? 0,
    }))
    .filter((r) => typeof r.status === 'string' || r.status >= 400 || r.status === -1)
    .slice(0, 5);
  return {
    actions: names.length,
    ...(failedAction ? { failedAction } : {}),
    lastActions: names.slice(-5),
    consoleErrors,
    failedRequests,
  };
}

/** Reads a trace.zip and summarises it; undefined when the file is gone or unreadable. */
export function readTraceSummary(file: string): TraceSummary | undefined {
  try {
    const files = readZip(fs.readFileSync(file));
    const text = (suffix: string) =>
      [...files.entries()]
        .filter(([name]) => name.endsWith(suffix))
        .map(([, data]) => data.toString('utf8'))
        .join('\n');
    return summariseTrace(text('.trace'), text('.network'));
  } catch {
    return undefined;
  }
}

/** One line per fact, for the triage note. */
export function formatTraceSummary(t: TraceSummary): string[] {
  return [
    ...(t.failedAction
      ? [
          `failed at: ${t.failedAction.name}${t.failedAction.target ? ` ${t.failedAction.target}` : ''}: ${t.failedAction.error}`,
        ]
      : []),
    ...(t.lastActions.length ? [`before it: ${t.lastActions.join(' → ')}`] : []),
    ...t.consoleErrors.map((e) => `console:   ${e}`),
    ...t.failedRequests.map((r) => `request:   ${r.method} ${r.url} → ${r.status}`),
  ];
}
