/**
 * Breaking changes to the event payloads in the order service's AsyncAPI document, between the base
 * branch and a pull request. JSON Schema compatibility depends on who reads the message:
 *
 *   receive (the service reads it): BACKWARD compatible. The new schema must accept every message
 *     the old one did, or producers that have not changed get dead-lettered.
 *   send (other services read it): FORWARD compatible. The new schema may not accept anything the
 *     old one did not, or a reader written against the old schema gets a message it cannot handle.
 *   both (orders.placed: the storefront sends, the service receives): FULL, both of the above.
 *
 * The checker understands the JSON Schema keywords zod writes for these payloads. Any other keyword
 * that changed is reported as possibly breaking: a check that cannot tell must not pass.
 */

type Schema = Record<string, unknown>;
const isSchema = (v: unknown): v is Schema => v !== null && typeof v === 'object' && !Array.isArray(v);
const asSchema = (v: unknown): Schema => (isSchema(v) ? v : {});
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const allowedValues = (s: Schema): unknown[] | undefined =>
  'const' in s ? [s.const] : Array.isArray(s.enum) ? s.enum : undefined;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const KNOWN = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'format',
  'pattern',
  'const',
  'enum',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'description',
  'title',
  'examples',
]);
const LOWER = ['minimum', 'minLength', 'minItems'] as const;
const UPPER = ['maximum', 'maxLength', 'maxItems'] as const;

/** What the two schemas are called in findings: the base branch's and the pull request's. */
export interface Names {
  a: string;
  b: string;
}

/**
 * The ways schema `b` refuses a value that schema `a` accepts, each named by where it is
 * ("/lines/items/sku") and saying which schema has what, so it reads right in either direction.
 * Empty: every value `a` accepts, `b` accepts too.
 */
export function narrowings(a: Schema, b: Schema, at = '', names: Names = { a: 'base', b: 'head' }): string[] {
  const where = at || '/';
  const show = (v: unknown) => (v === undefined ? 'none' : JSON.stringify(v));
  const both = (key: string, x: unknown, y: unknown) =>
    `${key} is ${show(x)} in ${names.a}, ${show(y)} in ${names.b}`;
  const out: string[] = [];

  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (!KNOWN.has(key) && !same(a[key], b[key]))
      out.push(`${where}: "${key}" differs, and this check cannot tell whether that refuses values`);

  if (b.type !== undefined && !same(a.type, b.type)) out.push(`${where}: ${both('type', a.type, b.type)}`);

  const inB = allowedValues(b);
  if (inB) {
    const inA = allowedValues(a);
    if (!inA) out.push(`${where}: limited to ${JSON.stringify(inB)} in ${names.b}, open in ${names.a}`);
    else {
      const lost = inA.filter((v) => !inB.some((w) => same(v, w)));
      if (lost.length) out.push(`${where}: ${JSON.stringify(lost)} allowed in ${names.a}, not in ${names.b}`);
    }
  }

  for (const key of ['format', 'pattern'] as const)
    if (b[key] !== undefined && b[key] !== a[key]) out.push(`${where}: ${both(key, a[key], b[key])}`);

  for (const key of LOWER)
    if (Number(b[key] ?? -Infinity) > Number(a[key] ?? -Infinity))
      out.push(`${where}: ${both(key, a[key], b[key])}`);
  for (const key of UPPER)
    if (Number(b[key] ?? Infinity) < Number(a[key] ?? Infinity))
      out.push(`${where}: ${both(key, a[key], b[key])}`);

  const requiredA = strings(a.required);
  for (const name of strings(b.required))
    if (!requiredA.includes(name))
      out.push(`${where}: "${name}" is required in ${names.b}, optional in ${names.a}`);

  const propsA = asSchema(a.properties);
  const propsB = asSchema(b.properties);
  const closedA = a.additionalProperties === false;
  const closedB = b.additionalProperties === false;
  if (closedB && !closedA) out.push(`${where}: unnamed properties allowed in ${names.a}, not in ${names.b}`);
  for (const name of Object.keys(propsA)) {
    if (name in propsB)
      out.push(...narrowings(asSchema(propsA[name]), asSchema(propsB[name]), `${at}/${name}`, names));
    else if (closedB) out.push(`${where}: "${name}" is in ${names.a}, not in ${names.b}`);
  }
  // A property only the new schema names: if the old one was open, old messages could carry it with
  // any value, so constraining it now refuses some of them.
  for (const name of Object.keys(propsB))
    if (!(name in propsA) && !closedA)
      out.push(
        ...narrowings({}, asSchema(propsB[name]), `${at}/${name}`, names).map(
          (p) => `${p} (named only in ${names.b})`,
        ),
      );

  if (a.items !== undefined || b.items !== undefined)
    out.push(...narrowings(asSchema(a.items), asSchema(b.items), `${at}/items`, names));
  return out;
}

export interface AsyncApi {
  channels: Record<string, { address: string; messages: Record<string, unknown> }>;
  operations: Record<string, { action: 'send' | 'receive'; channel: { $ref: string } }>;
  components?: { messages?: Record<string, unknown> };
}

/** The document's messages by "address message", each with its payload and who sends or receives it. */
function messages(doc: AsyncApi): Map<string, { payload: Schema; actions: Set<'send' | 'receive'> }> {
  const resolve = (m: unknown): Schema => {
    const ref = isSchema(m) && typeof m.$ref === 'string' ? m.$ref : undefined;
    const target = ref ? doc.components?.messages?.[ref.split('/').at(-1)!] : m;
    return asSchema(asSchema(target).payload);
  };
  const out = new Map<string, { payload: Schema; actions: Set<'send' | 'receive'> }>();
  for (const [id, channel] of Object.entries(doc.channels))
    for (const [name, message] of Object.entries(channel.messages)) {
      const actions = new Set(
        Object.values(doc.operations)
          .filter((o) => o.channel.$ref === `#/channels/${id}`)
          .map((o) => o.action),
      );
      out.set(`${channel.address} ${name}`, { payload: resolve(message), actions });
    }
  return out;
}

/** Breaking changes from `base` to `head`, one line each. */
export function asyncApiBreaking(base: AsyncApi, head: AsyncApi): string[] {
  const before = messages(base);
  const after = messages(head);
  const out: string[] = [];
  for (const [key, old] of before) {
    const now = after.get(key);
    if (!now) {
      out.push(`${key}: removed (or moved to another channel)`);
      continue;
    }
    const actions = new Set([...old.actions, ...now.actions]);
    if (actions.has('receive'))
      out.push(
        ...narrowings(old.payload, now.payload, '', { a: 'base', b: 'head' }).map(
          (p) => `${key} ${p}: head refuses messages base accepted, so producers may be refused`,
        ),
      );
    if (actions.has('send'))
      out.push(
        ...narrowings(now.payload, old.payload, '', { a: 'head', b: 'base' }).map(
          (p) => `${key} ${p}: head allows messages base did not, so readers may get what they cannot handle`,
        ),
      );
  }
  return [...new Set(out)];
}
