// Shared by the hooks. Claude Code and VS Code send the same idea under slightly different names, so
// every reader here accepts both spellings.
import fs from 'node:fs';

export function readEvent() {
  try {
    const text = fs.readFileSync(0, 'utf8');
    return text.trim() ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

export const toolName = (e) => e.tool_name ?? e.toolName ?? '';
export const toolInput = (e) => e.tool_input ?? e.toolInput ?? e.toolArgs ?? {};
export const sessionId = (e) =>
  String(e.session_id ?? e.sessionId ?? 'no-session').replace(/[^A-Za-z0-9._-]/g, '_');
export const eventName = (e) => e.hook_event_name ?? e.hookEventName ?? '';
