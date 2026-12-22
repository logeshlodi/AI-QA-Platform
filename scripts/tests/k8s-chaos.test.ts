// Unit tests for k8s-chaos.mjs: faults in the Kubernetes stack, and the steady state held through
// them.
import { describe, expect, it } from 'vitest';
import {
  EXPERIMENTS,
  netemCommands,
  selectExperiments,
  steadyState,
  unsupported,
  // @ts-expect-error -- a plain ESM script with no type declarations
} from '../k8s-chaos.mjs';

const held = {
  name: 'service-pod-killed',
  orders: 300,
  refused: 0,
  confirmed: 300,
  rejected: 0,
  pending: 0,
  stockLeft: 0,
  recoveredMs: 12_000,
};

describe('k8s:chaos: faults in the Kubernetes stack, and the steady state through them', () => {
  it('names every experiment with a hypothesis, a fault and when it starts', () => {
    for (const e of EXPERIMENTS) {
      expect(e.name).toMatch(/^[a-z-]+$/);
      expect(e.hypothesis.length).toBeGreaterThan(20);
      expect(['kill', 'netem']).toContain(e.fault.kind);
      expect(e.at).toBeGreaterThan(0);
      expect(e.at).toBeLessThan(1);
    }
  });

  it('runs the experiments asked for, in that order, and refuses a name it does not know', () => {
    expect(selectExperiments(undefined)).toBe(EXPERIMENTS);
    expect(
      selectExperiments('network-loss, service-pod-killed').map((e: { name: string }) => e.name),
    ).toEqual(['network-loss', 'service-pod-killed']);
    expect(() => selectExperiments('pod-kill')).toThrow(
      /unknown experiment\(s\): pod-kill; known: service-pod-killed/,
    );
  });

  it('builds the tc commands that add and remove a netem fault, and nothing else', () => {
    expect(netemCommands('delay 200ms 50ms')).toEqual({
      add: ['tc', 'qdisc', 'replace', 'dev', 'eth0', 'root', 'netem', 'delay', '200ms', '50ms'],
      remove: ['tc', 'qdisc', 'del', 'dev', 'eth0', 'root'],
    });
    expect(netemCommands('loss 10%').add.slice(-2)).toEqual(['loss', '10%']);
    expect(() => netemCommands('delay 200ms; rm -rf /')).toThrow(/not a netem fault/);
  });

  it('tells a kernel without netem from a real failure', () => {
    expect(unsupported('tc … exited 2: Error: Specified qdisc kind is unknown.')).toMatch(/has no netem/);
    expect(unsupported('tc … exited 1: RTNETLINK answers: Operation not permitted')).toBeUndefined();
  });

  it('passes a run where every order was confirmed once, stock adds up and the service recovered in time', () => {
    expect(steadyState(held)).toEqual([]);
    // A refused order is not a breach when it never got in, nor when it did and was decided once
    // (its client timed out; asking about it finds it): stock still adds up either way.
    expect(steadyState({ ...held, refused: 2, confirmed: 298, neverTaken: 2, stockLeft: 2 })).toEqual([]);
    expect(steadyState({ ...held, refused: 2, confirmed: 300, takenAfterRefusal: 2, stockLeft: 0 })).toEqual(
      [],
    );
  });

  it('names a lost order, a doubled reservation, stock that does not add up and a slow recovery', () => {
    expect(
      steadyState({ ...held, confirmed: 297, pending: 2, rejected: 1, stockLeft: 2, recoveredMs: 200_000 }),
    ).toEqual([
      'service-pod-killed: 2 order(s) taken but never decided (lost)',
      'service-pod-killed: 1 order(s) rejected for stock that was exactly enough (an order reserved twice)',
      'service-pod-killed: stock left 2, expected 3 (300 less 297 confirmed): an order got in that its client was told failed, or stock moved twice',
      'service-pod-killed: the service took 200 s to recover, over the 120 s budget',
    ]);
    expect(steadyState({ ...held, recoveredMs: undefined })).toEqual([
      'service-pod-killed: the service did not answer /health again',
    ]);
  });
});
