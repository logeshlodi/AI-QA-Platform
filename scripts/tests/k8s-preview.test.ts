// Unit tests for k8s-preview.mjs: a pull request deployed to a namespace of its own.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NODE_PORT_KEYS,
  portClash,
  previewNamespace,
  previewNodePorts,
  previewSetArgs,
  previewsIn,
  pullRequestNumber,
  // @ts-expect-error -- a plain ESM script with no type declarations
} from '../k8s-preview.mjs';

const values = fs.readFileSync(
  path.resolve(__dirname, '..', '..', 'infrastructure', 'kubernetes', 'aiqa-stack', 'values.yaml'),
  'utf8',
);

describe('k8s:preview: a pull request in a namespace of its own', () => {
  it('names the namespace after the pull request, and refuses anything else', () => {
    expect(previewNamespace(148)).toBe('aiqa-pr-148');
    expect(previewNamespace('7')).toBe('aiqa-pr-7');
    for (const bad of [undefined, '', 'abc', '0', '-3', '1.5'])
      expect(() => pullRequestNumber(bad)).toThrow(/pull request number/);
  });

  it("gives each preview its own block of node ports, apart from the main stack's", () => {
    const ports = previewNodePorts(148);
    expect(Object.keys(ports)).toEqual(NODE_PORT_KEYS);
    const used = Object.values(ports) as number[];
    expect(new Set(used).size).toBe(used.length);
    const mainStack = [...values.matchAll(/^\s+\w+: (30\d{3})$/gm)].map((m) => Number(m[1]));
    expect(mainStack.length).toBeGreaterThan(5);
    for (const port of used) expect(mainStack).not.toContain(port);
    for (let pr = 1; pr <= 200; pr++)
      for (const port of Object.values(previewNodePorts(pr)) as number[]) {
        expect(port).toBeGreaterThanOrEqual(30500);
        expect(port).toBeLessThanOrEqual(32767);
      }
    expect(previewNodePorts(149).orderService).not.toBe(ports.orderService);
  });

  it('covers every node port the chart has', () => {
    const block = values.slice(
      values.indexOf('nodePorts:'),
      values.indexOf('\n\n', values.indexOf('nodePorts:')),
    );
    const keys = [...block.matchAll(/^\s+(\w+): \d+$/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual([...NODE_PORT_KEYS].sort());
  });

  it('passes the ports to Helm as --set arguments', () => {
    const args = previewSetArgs(2) as string[];
    expect(args.slice(0, 2)).toEqual(['--set', 'nodePorts.orderService=30600']);
    expect(args).toHaveLength(NODE_PORT_KEYS.length * 2);
  });

  it('finds the previews among the namespaces, and a clash of port blocks', () => {
    const previews = previewsIn(
      'namespace/aiqa\nnamespace/aiqa-pr-148\nnamespace/kube-system\nnamespace/aiqa-pr-12\n',
    );
    expect(previews).toEqual([
      { name: 'aiqa-pr-148', pr: 148 },
      { name: 'aiqa-pr-12', pr: 12 },
    ]);
    expect(portClash(188, previews)).toEqual({ name: 'aiqa-pr-148', pr: 148 });
    expect(portClash(149, previews)).toBeUndefined();
    expect(portClash(148, previews)).toBeUndefined();
  });
});
