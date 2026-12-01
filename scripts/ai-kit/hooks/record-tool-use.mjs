#!/usr/bin/env node
// PostToolUse hook: appends one JSON line per tool call to .aiqa/ai-kit/tool-use/<session>.jsonl, so
// a session can be replayed, measured or audited later. Secrets are masked before anything is written.
// Never blocks: a logging failure must not stop the work.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eventName, readEvent, sessionId, toolInput, toolName } from './common.mjs';

const SECRET_KEY = /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|private[-_]?key)/i;
/** [pattern, replacement] pairs for secrets recognisable by their shape. */
const SECRET_VALUE = [
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[redacted]'], // GitHub tokens
  [/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[redacted]'], // OpenAI-style keys
  [/\bAKIA[0-9A-Z]{16}\b/g, '[redacted]'], // AWS access key ids
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g, '[redacted]'], // Slack tokens
  [/(Bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/gi, '$1[redacted]'],
  [/((?:password|passwd|pwd|token|secret)\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]'],
];
const MAX_STRING = 2000;

/** Masks secrets in any JSON-able value, by key name and by value shape, and trims long strings. */
export function redact(value, key = '') {
  if (value == null) return value;
  if (typeof value === 'string') {
    if (SECRET_KEY.test(key)) return '[redacted]';
    let s = value;
    for (const [re, to] of SECRET_VALUE) s = s.replace(re, to);
    return s.length > MAX_STRING
      ? `${s.slice(0, MAX_STRING)}… [${s.length - MAX_STRING} more characters]`
      : s;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, key));
  if (typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SECRET_KEY.test(k) && typeof v !== 'object' ? '[redacted]' : redact(v, k),
      ]),
    );
  return value;
}

function main() {
  try {
    const event = readEvent();
    const dir = path.join(process.env.CLAUDE_PROJECT_DIR ?? process.cwd(), '.aiqa', 'ai-kit', 'tool-use');
    fs.mkdirSync(dir, { recursive: true });
    const response = event.tool_response ?? event.toolResult ?? event.tool_output;
    const line = {
      at: new Date().toISOString(),
      event: eventName(event) || 'PostToolUse',
      tool: toolName(event),
      input: redact(toolInput(event)),
      ok: !(
        response &&
        typeof response === 'object' &&
        (response.is_error || response.isError || response.error)
      ),
    };
    fs.appendFileSync(path.join(dir, `${sessionId(event)}.jsonl`), `${JSON.stringify(line)}\n`);
  } catch {
    // Logging is best-effort.
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
