import { describe, expect, it } from 'vitest';
import { asyncApiDocument } from '../../../../apps/order-service/src/asyncapi';
import { asyncApiBreaking, narrowings, type AsyncApi } from '../../src/asyncapi-diff';

// Each rule both ways: the change that breaks a producer or a reader is reported, the one that does not is not.

const committed = asyncApiDocument() as unknown as AsyncApi;
type Payload = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- edits of a generated JSON document
/** The document with one change, the way a pull request would make it. */
function changed(edit: (payloadOf: (message: string) => Payload, doc: AsyncApi) => void): AsyncApi {
  const doc = structuredClone(committed);
  const payloadOf = (message: string) => {
    for (const channel of Object.values(doc.channels)) {
      const m = channel.messages[message] as Payload | undefined;
      if (!m) continue;
      const target = typeof m.$ref === 'string' ? doc.components!.messages![m.$ref.split('/').at(-1)!] : m;
      return (target as Payload).payload as Payload;
    }
    throw new Error(`no message ${message}`);
  };
  edit(payloadOf, doc);
  return doc;
}

describe('narrowings: what the new schema refuses that the old one accepted', () => {
  it('none for the same schema, or a wider one', () => {
    const s = { type: 'object', properties: { a: { type: 'string', minLength: 1 } }, required: ['a'] };
    expect(narrowings(s, structuredClone(s))).toEqual([]);
    expect(narrowings({ minLength: 2, maxLength: 5 }, { minLength: 1, maxLength: 10 })).toEqual([]);
  });

  it('a changed type, a new requirement, tighter bounds', () => {
    expect(narrowings({ type: 'string' }, { type: 'integer' })).toEqual([
      '/: type is "string" in base, "integer" in head',
    ]);
    expect(narrowings({ required: [] }, { required: ['reason'] })).toEqual([
      '/: "reason" is required in head, optional in base',
    ]);
    expect(narrowings({ minimum: 1, maxLength: 10 }, { minimum: 2, maxLength: 5 })).toEqual([
      '/: minimum is 1 in base, 2 in head',
      '/: maxLength is 10 in base, 5 in head',
    ]);
  });

  it('a value dropped from an enum or const, a removed property of a closed object, found inside arrays too', () => {
    expect(narrowings({ enum: ['A', 'B'] }, { enum: ['A'] })).toEqual([
      '/: ["B"] allowed in base, not in head',
    ]);
    const lines = (props: object) => ({
      type: 'array',
      items: { type: 'object', properties: props, additionalProperties: false },
    });
    expect(narrowings(lines({ sku: {}, quantity: {} }), lines({ sku: {} }))).toEqual([
      '/items: "quantity" is in base, not in head',
    ]);
  });

  it('a keyword it does not understand counts as possibly breaking', () => {
    expect(narrowings({}, { multipleOf: 5 })[0]).toMatch(/"multipleOf" differs, and this check cannot tell/);
  });
});

describe('asyncApiBreaking: base document against head document', () => {
  it('none for the order service document against itself', () => {
    expect(asyncApiBreaking(committed, structuredClone(committed))).toEqual([]);
  });

  it('a sent event gaining a field breaks its readers (forward compatibility)', () => {
    const head = changed((p) => (p('orderRejected').properties.retryable = { type: 'boolean' }));
    expect(asyncApiBreaking(committed, head)).toEqual([
      'orders.rejected orderRejected /: "retryable" is in head, not in base: head allows messages base did not, so readers may get what they cannot handle',
    ]);
  });

  it('a sent event tightening a field does not', () => {
    const head = changed((p) => (p('orderRejected').properties.reason.maxLength = 500));
    expect(asyncApiBreaking(committed, head)).toEqual([]);
  });

  it('orders.placed is sent and received, so it must stay compatible both ways (full)', () => {
    const tighter = changed((p) => (p('orderPlaced').properties.lines.maxItems = 1));
    expect(asyncApiBreaking(committed, tighter)).toEqual([
      'orders.placed orderPlaced /lines: maxItems is none in base, 1 in head: head refuses messages base accepted, so producers may be refused',
    ]);
    const looser = changed((p) => (p('orderPlaced').properties.lines.minItems = 0));
    expect(asyncApiBreaking(committed, looser)).toEqual([
      'orders.placed orderPlaced /lines: minItems is 0 in head, 1 in base: head allows messages base did not, so readers may get what they cannot handle',
    ]);
  });

  it('a channel whose address moved', () => {
    const head = changed((_, doc) => (doc.channels.ordersRejected!.address = 'orders.refused'));
    expect(asyncApiBreaking(committed, head)).toEqual([
      'orders.rejected orderRejected: removed (or moved to another channel)',
    ]);
  });
});
