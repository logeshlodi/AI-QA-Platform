// Unit tests for k8s-scale.mjs: the order service at one, three and three-to-one replicas.
import { describe, expect, it } from 'vitest';
import {
  confirmedCount,
  consumerMembers,
  groupSettled,
  newOrder,
  shares,
  verdict,
  // @ts-expect-error -- a plain ESM script with no type declarations
} from '../k8s-scale.mjs';

describe('k8s:scale: the order service at one, three and three-to-one replicas', () => {
  it('places orders the service accepts: one unit, total matching the line', () => {
    const order = newOrder('SCALE-1');
    expect(order.totalCents).toBe(order.lines[0].quantity * order.lines[0].unitPriceCents);
    expect(order.id).not.toBe(newOrder('SCALE-1').id);
  });

  it('reads the consumer group members, and nothing while it rebalances', () => {
    const settled = [
      'GROUP           CONSUMER-ID                         HOST           CLIENT-ID       #PARTITIONS',
      'order-service   order-service-1a2b                  /10.244.0.12   order-service   1',
      'order-service   order-service-3c4d                  /10.244.0.13   order-service   1',
      'order-service   order-service-5e6f                  /10.244.0.14   order-service   1',
    ].join('\n');
    const members = consumerMembers(settled);
    expect(members).toHaveLength(3);
    expect(groupSettled(members, 3)).toBe(true);
    expect(groupSettled(members, 1)).toBe(false);
    expect(consumerMembers("Warning: Consumer group 'order-service' is rebalancing.")).toEqual([]);
    const lopsided = consumerMembers(settled.replace(/1$/m, '0'));
    expect(groupSettled(lopsided, 3)).toBe(false);
  });

  it('counts confirmed orders from a replica’s metrics, whatever the other labels', () => {
    const text = [
      '# TYPE orders_processed_total counter',
      'orders_processed_total{outcome="confirmed",otel_scope_name="order-service"} 40',
      'orders_processed_total{outcome="duplicate",otel_scope_name="order-service"} 2',
    ].join('\n');
    expect(confirmedCount(text)).toBe(40);
    expect(confirmedCount('')).toBe(0);
  });

  it('works out each replica’s share of a phase from before and after', () => {
    expect(shares({ a: 10, b: 0 }, { a: 30, b: 20, c: 40 })).toEqual({ a: 0.25, b: 0.25, c: 0.5 });
  });

  const phase = (name: string, extra: object = {}) => ({
    name,
    orders: 100,
    refused: 0,
    confirmed: 100,
    rejected: 0,
    pending: 0,
    perSecond: 50,
    ...extra,
  });

  it('passes when nothing is lost or doubled, the work is spread and three are not slower', () => {
    const phases = [
      phase('one replica'),
      phase('three replicas', { perSecond: 60, shares: { a: 0.3, b: 0.35, c: 0.35 } }),
      phase('three to one under load'),
    ];
    expect(verdict(phases)).toEqual([]);
  });

  it('names each way scaling can go wrong', () => {
    const problems = verdict([
      phase('one replica'),
      phase('three replicas', { perSecond: 20, shares: { a: 0.9, b: 0.1 } }),
      phase('three to one under load', { pending: 3, rejected: 1, refused: 2 }),
    ]);
    expect(problems).toEqual([
      'three to one under load: 3 of 100 orders never decided',
      'three to one under load: 1 orders rejected, so stock was reserved twice somewhere',
      'three to one under load: 2 orders refused by POST /orders',
      'three replicas: b handled 10.0% of the orders',
      'three replicas: 2 replicas reported, not 3',
      "three replicas ran at 0.40x one replica's rate (gate 0.5x)",
    ]);
  });

  it('accepts three replicas sharing one machine at two thirds of one replica, as GitHub runners measure', () => {
    expect(
      verdict([
        phase('one replica', { perSecond: 136 }),
        phase('three replicas', { perSecond: 91 }),
        phase('three to one under load'),
      ]),
    ).toEqual([]);
  });
});
