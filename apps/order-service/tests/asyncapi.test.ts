// Unit tests for the AsyncAPI document, checked against the AsyncAPI 3.0 structure and its
// references.
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { asyncApiDocument, CHANNELS } from '../src/asyncapi';
import { TOPICS } from '../src/config';

const doc = asyncApiDocument();

// The parts of the AsyncAPI 3.0 structure this document uses. No AsyncAPI parser is installed for
// one document; this schema and the reference check below catch what such a parser would for it.
const ref = z.object({ $ref: z.string().startsWith('#/') });
const asyncApi3 = z.object({
  asyncapi: z.literal('3.0.0'),
  info: z.object({ title: z.string().min(1), version: z.string().min(1) }),
  servers: z.record(z.string(), z.object({ host: z.string(), protocol: z.literal('kafka') })),
  channels: z.record(
    z.string(),
    z.object({
      address: z.string().min(1),
      description: z.string().optional(),
      messages: z.record(z.string(), ref),
    }),
  ),
  operations: z.record(
    z.string(),
    z.object({ action: z.enum(['send', 'receive']), channel: ref, messages: z.array(ref).min(1) }),
  ),
  components: z.object({
    messages: z.record(
      z.string(),
      z.object({
        name: z.string(),
        contentType: z.literal('application/json'),
        payload: z.record(z.string(), z.unknown()),
        examples: z.array(z.object({ payload: z.unknown() })).min(1),
      }),
    ),
  }),
});

/** Follows a local "#/a/b" reference through the document. */
const resolve = (pointer: string): unknown =>
  pointer
    .slice(2)
    .split('/')
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], doc);

describe('AsyncAPI document of the events', () => {
  it('has the AsyncAPI 3.0 shape, and every $ref in it points at something', () => {
    expect(() => asyncApi3.parse(doc)).not.toThrow();
    const refs = JSON.stringify(doc).match(/"\$ref":"([^"]+)"/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const match of refs) {
      const pointer = match.slice('"$ref":"'.length, -1);
      expect(resolve(pointer), pointer).toBeDefined();
    }
  });

  it('names every topic the service uses, and nothing else', () => {
    const addresses = Object.values(doc.channels).map((c) => (c as { address: string }).address);
    expect(addresses.sort()).toEqual(Object.values(TOPICS).sort());
  });

  it('says the service both publishes and consumes orders.placed, and only publishes the rest', () => {
    const actions = (channel: string) =>
      Object.values(doc.operations)
        .map((o) => o as { action: string; channel: { $ref: string } })
        .filter((o) => o.channel.$ref === `#/channels/${channel}`)
        .map((o) => o.action)
        .sort();
    expect(actions('ordersPlaced')).toEqual(['receive', 'send']);
    for (const channel of ['ordersConfirmed', 'ordersRejected', 'ordersDeadLettered'])
      expect(actions(channel)).toEqual(['send']);
  });

  it("each message's example, built by the service's own event builders, matches its payload schema", () => {
    const ajv = addFormats(new Ajv2020({ allErrors: true, strict: false }));
    for (const { message } of Object.values(CHANNELS)) {
      const validate = ajv.compile(message.payload);
      for (const example of message.examples)
        expect(validate(example.payload), `${message.name}: ${ajv.errorsText(validate.errors)}`).toBe(true);
    }
  });

  it('refuses in the schema what the service refuses: a confirmed event without an order id', () => {
    const ajv = addFormats(new Ajv2020({ strict: false }));
    const validate = ajv.compile(CHANNELS.ordersConfirmed.message.payload);
    expect(validate({ totalCents: 100 })).toBe(false);
    expect(validate({ orderId: 'not-a-uuid', totalCents: 100 })).toBe(false);
  });
});
