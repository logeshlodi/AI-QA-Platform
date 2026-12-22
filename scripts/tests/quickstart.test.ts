// Unit tests for quickstart.mjs: one command from a fresh clone to a green run.
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { nodeSupported, parseVersion, plan, TOOLS } from '../quickstart.mjs';

describe('quickstart: one command from a fresh clone to a green run', () => {
  it('accepts the Node versions package.json accepts, and no others', () => {
    expect(nodeSupported('v24.22.3')).toBe(true);
    expect(nodeSupported('v24.6.0')).toBe(true);
    expect(nodeSupported('v22.22.0')).toBe(true);
    expect(nodeSupported('v26.0.0')).toBe(true);
    expect(nodeSupported('v24.5.9')).toBe(false);
    expect(nodeSupported('v22.21.9')).toBe(false);
    expect(nodeSupported('v23.3.0')).toBe(false);
    expect(nodeSupported(undefined)).toBe(false);
    expect(parseVersion('git version 2.47.1.windows.1')).toEqual([2, 47, 1]);
  });

  it('checks only, installs and tests, or adds the stack, depending on the flags', () => {
    expect(plan({ check: true })).toEqual([]);
    const base = plan() as { title: string; command: string }[];
    expect(base.map((s) => s.command)).toEqual([
      expect.stringContaining('install --frozen-lockfile'),
      'npx pnpm browsers',
      'npx pnpm test:unit',
      expect.stringContaining('--grep @smoke'),
    ]);
    const withStack = plan({ stack: true }) as { command: string }[];
    expect(withStack.slice(-2).map((s) => s.command)).toEqual(['npx pnpm stack:up', 'npx pnpm test:data']);
  });

  it('requires only Node and Git; Docker and Ollama are optional, each with a guide', () => {
    const tools = TOOLS as { name: string; required: boolean; guide: string }[];
    expect(tools.filter((t) => t.required).map((t) => t.name)).toEqual(['Node.js', 'Git']);
    for (const t of tools) expect(t.guide).toMatch(/^docs\/setup\/.+\.md$/);
  });
});
