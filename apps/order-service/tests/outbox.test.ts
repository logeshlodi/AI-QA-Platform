// Unit tests for the outbox relay against the in-memory store, and for enqueueing events.
import { describe, expect, it, vi } from 'vitest';
import {
  enqueue,
  MemoryOutboxStore,
  OutboxRelay,
  type OutboxEntry,
  type OutboxKind,
  type OutboxRow,
} from '../src/outbox';

// The relay against the in-memory store. The Postgres store's SQL is checked against a real database
// in the data suite (packages/data-framework/tests/flows/outbox.spec.ts).

const entry = (kind: OutboxKind, payload: unknown): OutboxEntry => ({ kind, payload, headers: {} });

function setup(fail: Partial<Record<OutboxKind, number>> = {}) {
  let t = 0;
  const store = new MemoryOutboxStore(() => t);
  const sent: { kind: string; payload: unknown }[] = [];
  const failures = { ...fail };
  const handler = (kind: OutboxKind) => async (row: OutboxRow) => {
    if ((failures[kind] ?? 0) > 0) {
      failures[kind]!--;
      throw new Error(`${kind} down`);
    }
    sent.push({ kind, payload: row.payload });
  };
  const relay = new OutboxRelay(store, {
    handlers: { kafka: handler('kafka'), rabbit: handler('rabbit'), 'payment-void': handler('payment-void') },
    maxAttempts: { 'payment-void': 2 },
    backoffMs: () => 1000,
  });
  return { store, relay, sent, advance: (ms: number) => (t += ms) };
}

describe('outbox relay', () => {
  it('sends every row once, in the order they were written', async () => {
    const { store, relay, sent } = setup();
    store.add([entry('kafka', 1), entry('rabbit', 1), entry('kafka', 2)]);
    await relay.drain();
    expect(sent).toEqual([
      { kind: 'kafka', payload: 1 },
      { kind: 'rabbit', payload: 1 },
      { kind: 'kafka', payload: 2 },
    ]);
    expect(store.pending).toEqual([]);
    await relay.drain();
    expect(sent).toHaveLength(3); // nothing is sent twice
  });

  it('keeps events while Kafka is down, holds later ones back so they keep their order, and sends them once it is back', async () => {
    const { store, relay, sent, advance } = setup({ kafka: 1 });
    store.add([entry('kafka', 1), entry('kafka', 2)]);
    await relay.runOnce();
    expect(sent).toEqual([]);
    expect(store.pending.map((r) => [r.payload, r.attempts])).toEqual([
      [1, 1],
      [2, 0], // handed back untried: this attempt did not count
    ]);
    await relay.runOnce();
    expect(sent).toEqual([]); // the first is not due yet, and nothing overtakes it
    advance(1000);
    await relay.drain();
    expect(sent.map((s) => s.payload)).toEqual([1, 2]);
  });

  it('a payment void that keeps failing is given up after its attempts; events are not held up by it', async () => {
    const { store, relay, sent, advance } = setup({ 'payment-void': 5 });
    store.add([entry('payment-void', 'A-1'), entry('kafka', 1)]);
    await relay.runOnce();
    expect(sent).toEqual([{ kind: 'kafka', payload: 1 }]);
    advance(1000);
    await relay.runOnce();
    expect(store.rows.find((r) => r.kind === 'payment-void')).toMatchObject({ attempts: 2, givenUp: true });
    expect(store.pending).toEqual([]);
  });

  it('kick sends without waiting for the sweep, and a kick during a run is not lost', async () => {
    const { store, relay, sent } = setup();
    store.add([entry('kafka', 1)]);
    relay.kick();
    store.add([entry('kafka', 2)]);
    relay.kick();
    await vi.waitFor(() => expect(sent.map((s) => s.payload)).toEqual([1, 2]));
    await relay.stop();
  });
});

describe('enqueue', () => {
  it('writes every entry in one statement, so a slow database costs one round trip', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const client = { query: async (sql: string, params: unknown[]) => void calls.push({ sql, params }) };
    await enqueue(client as never, [entry('kafka', 1), entry('rabbit', 2)]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toContain('VALUES ($1, $2, $3), ($4, $5, $6)');
    expect(calls[0]!.params).toEqual(['kafka', '1', '{}', 'rabbit', '2', '{}']);
    await enqueue(client as never, []);
    expect(calls).toHaveLength(1);
  });
});
