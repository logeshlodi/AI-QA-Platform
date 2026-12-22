// Unit tests for the flame graph made from a load run's profile.
import { describe, expect, it } from 'vitest';
import { callTree, flameGraphSvg, type CpuProfile } from '../src/flame';

const frame = (functionName: string, url = '/app/src/main.ts', lineNumber = 0) => ({
  functionName,
  url,
  lineNumber,
});
const profile: CpuProfile = {
  nodes: [
    { id: 1, callFrame: frame('(root)', ''), children: [2, 3, 6] },
    { id: 2, callFrame: frame('(idle)', ''), hitCount: 500 },
    { id: 3, callFrame: frame('handle', '/app/src/main.ts', 59), hitCount: 10, children: [4, 5] },
    { id: 4, callFrame: frame('saveOrder', '/app/src/db.ts', 69), hitCount: 60 },
    { id: 5, callFrame: frame('parse', '/app/node_modules/zod/index.js', 1), hitCount: 30 },
    { id: 6, callFrame: frame('handle', '/app/src/main.ts', 59), hitCount: 0, children: [7] },
    { id: 7, callFrame: frame('saveOrder', '/app/src/db.ts', 69), hitCount: 20 },
  ],
};

describe('flame graph', () => {
  it('merges the same function under the same caller and leaves idle time out', () => {
    const root = callTree(profile);
    expect(root.total).toBe(120);
    const handle = root.children.get('handle main.ts:60')!;
    expect(handle.total).toBe(120);
    expect(handle.children.get('saveOrder db.ts:70')!.total).toBe(80);
    expect(handle.children.get('parse node_modules/zod/index.js:2')!.total).toBe(30);
    expect([...root.children.keys()].some((k) => k.includes('idle'))).toBe(false);
  });
  it('draws boxes as wide as their share, with the share in the tooltip', () => {
    const svg = flameGraphSvg(profile, 'order service', 1200);
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('<title>saveOrder db.ts:70 (66.7%)</title>');
    expect(svg).toMatch(/width="800\.0"/);
    expect(svg).not.toContain('{Y');
  });
});
