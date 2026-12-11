import { z } from 'zod';
import { TOPICS } from './config';
import { placedOrder, type PlacedOrder } from './contract';
import {
  confirmedEvent,
  deadLetterEvent,
  orderConfirmed,
  orderDeadLettered,
  orderRejected,
  rejectedEvent,
} from './events';

/**
 * The order service's Kafka events as an AsyncAPI 3.0 document: what the OpenAPI document is for its
 * HTTP API. It is built from the same zod schemas the service checks and builds events with, so it
 * cannot drift from what is published, and its examples come from the service's own event builders.
 * The contract tests check the notifications consumer's message pact against it.
 */

/** zod to JSON Schema 2020-12 (AsyncAPI's default schema format accepts it); $schema is dropped. */
function payload(type: z.ZodType, io: 'input' | 'output' = 'output'): Record<string, unknown> {
  const generated = z.toJSONSchema(type, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  delete generated.$schema;
  return generated;
}

/** An order used only to build the documented examples. */
const EXAMPLE_ORDER: PlacedOrder = {
  id: '7d1c5a8e-3f2b-4c6d-9e8a-1b2c3d4e5f60',
  customerId: 'c0ffee00-1234-4abc-8def-0123456789ab',
  currency: 'USD',
  totalCents: 2500,
  lines: [{ sku: 'SKU-1', quantity: 2, unitPriceCents: 1250 }],
};

const message = (name: string, title: string, schema: Record<string, unknown>, example: unknown) => ({
  name,
  title,
  contentType: 'application/json',
  payload: schema,
  // Every topic is keyed by the order id (the dead-letter topic keeps the key the bad message came with).
  bindings: { kafka: { key: { type: 'string' }, bindingVersion: '0.5.0' } },
  examples: [{ name: 'example', payload: example }],
});

/** Each topic, the message on it, and whether the service sends it, receives it, or both. */
export const CHANNELS = {
  ordersPlaced: {
    address: TOPICS.placed,
    description:
      'An order accepted over HTTP, waiting to be processed. The service publishes and consumes it.',
    message: message('orderPlaced', 'Order placed', payload(placedOrder, 'input'), EXAMPLE_ORDER),
    actions: ['send', 'receive'],
  },
  ordersConfirmed: {
    address: TOPICS.confirmed,
    description: 'The order was stocked and saved.',
    message: message(
      'orderConfirmed',
      'Order confirmed',
      payload(orderConfirmed),
      confirmedEvent(EXAMPLE_ORDER),
    ),
    actions: ['send'],
  },
  ordersRejected: {
    address: TOPICS.rejected,
    description: 'The order could not be taken; the reason says why.',
    message: message(
      'orderRejected',
      'Order rejected',
      payload(orderRejected),
      rejectedEvent(EXAMPLE_ORDER, 'insufficient stock for SKU-1: wanted 2, have 0'),
    ),
    actions: ['send'],
  },
  ordersDeadLettered: {
    address: TOPICS.deadLetter,
    description: 'A message on orders.placed that could not be read, with the raw payload.',
    message: message(
      'orderDeadLettered',
      'Order dead-lettered',
      payload(orderDeadLettered),
      deadLetterEvent('not JSON', '{oops'),
    ),
    actions: ['send'],
  },
} as const;

export type ChannelId = keyof typeof CHANNELS;

type Ref = { $ref: string };
type Message = (typeof CHANNELS)[ChannelId]['message'];

export function asyncApiDocument({ kafkaHost = 'localhost:9092' }: { kafkaHost?: string } = {}) {
  const channels: Record<string, { address: string; description: string; messages: Record<string, Ref> }> =
    {};
  const operations: Record<string, { action: 'send' | 'receive'; channel: Ref; messages: Ref[] }> = {};
  const messages: Record<string, Message> = {};
  for (const [id, channel] of Object.entries(CHANNELS)) {
    const { name } = channel.message;
    messages[name] = channel.message;
    channels[id] = {
      address: channel.address,
      description: channel.description,
      messages: { [name]: { $ref: `#/components/messages/${name}` } },
    };
    for (const action of channel.actions) {
      operations[`${action}${name[0]!.toUpperCase()}${name.slice(1)}`] = {
        action,
        channel: { $ref: `#/channels/${id}` },
        messages: [{ $ref: `#/channels/${id}/messages/${name}` }],
      };
    }
  }
  return {
    asyncapi: '3.0.0',
    info: {
      title: 'Order service events',
      version: '1.0.0',
      description:
        'The Kafka topics the order service publishes and consumes. Keys are the order id, so the ' +
        "events for one order stay in order on one partition. The HTTP API's OpenAPI document is at GET /openapi.json.",
    },
    defaultContentType: 'application/json',
    servers: { kafka: { host: kafkaHost, protocol: 'kafka', description: 'The stack’s Kafka broker' } },
    channels,
    operations,
    components: { messages },
  };
}
