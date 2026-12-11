/**
 * Breaking changes between two versions of an OpenAPI 3.1 document: what would stop an existing client
 * from working. The pull request check builds the document from the base branch and from the pull
 * request and fails on any of these, so a break is a decision (a new /v2, or the breaking-change
 * label) rather than an accident.
 *
 * The direction matters. A request schema may accept more, never less; a response schema may promise
 * less variety, never more. So a new optional request field is fine and a new required one is not; a
 * response that may now be null, or a new enum value in a response, can break a client that handled
 * every case it knew.
 *
 * The order service's document has its schemas inline (zod's output); a `$ref` is compared as text.
 */

type Schema = Record<string, unknown>;
interface Operation {
  parameters?: { name: string; in: string; required?: boolean; schema?: Schema }[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
  security?: unknown[];
}
export interface OpenApi {
  paths?: Record<string, Record<string, unknown>>;
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];
type Direction = 'request' | 'response';

const asSchema = (value: unknown): Schema | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Schema) : undefined;

/** The JSON types a schema allows; `anyOf`/`oneOf` branches add theirs. Undefined means any type. */
function types(schema: Schema): Set<string> | undefined {
  const branches = [...((schema.anyOf as Schema[]) ?? []), ...((schema.oneOf as Schema[]) ?? [])];
  const own = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (own.length === 0 && branches.length === 0) {
    if ('const' in schema) return new Set([schema.const === null ? 'null' : typeof schema.const]);
    if (Array.isArray(schema.enum)) return new Set(schema.enum.map((v) => (v === null ? 'null' : typeof v)));
    return undefined;
  }
  const all = new Set<string>(own as string[]);
  for (const branch of branches) {
    const inner = types(branch);
    if (!inner) return undefined;
    inner.forEach((t) => all.add(t));
  }
  // An integer is a number: going from integer to number widens, from number to integer narrows.
  if (all.has('integer') && all.has('number')) all.delete('integer');
  return all;
}

/** The one branch that is not null, for a nullable schema written as anyOf [X, {type: null}]. */
function nonNull(schema: Schema): Schema {
  const branches = (schema.anyOf as Schema[] | undefined)?.filter((b) => b.type !== 'null');
  return branches?.length === 1 ? branches[0]! : schema;
}

const allowedValues = (schema: Schema): unknown[] | undefined =>
  'const' in schema ? [schema.const] : Array.isArray(schema.enum) ? schema.enum : undefined;

const covers = (wide: Set<string>, narrow: Set<string>) =>
  [...narrow].every((t) => wide.has(t) || (t === 'integer' && wide.has('number')));

/** A schema keyword's value as text, without the quotes JSON would put round a string. */
const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

/** Every way `head` breaks a client written against `base`, for one schema. */
export function compareSchemas(base: Schema, head: Schema, direction: Direction, at: string): string[] {
  const problems: string[] = [];
  if (base.$ref !== undefined || head.$ref !== undefined) {
    if (base.$ref !== head.$ref) problems.push(`${at}: now refers to ${String(head.$ref)}`);
    return problems;
  }
  const baseTypes = types(base);
  const headTypes = types(head);
  // Undefined means "any type". A request must still take every type it took; a response must not
  // start returning a type it never did.
  const missing = (wide: Set<string>, narrow: Set<string>) =>
    [...narrow].filter((t) => !covers(wide, new Set([t])));
  if (direction === 'request' && headTypes) {
    if (!baseTypes) problems.push(`${at}: now accepts only ${[...headTypes].join(', ')}`);
    else if (missing(headTypes, baseTypes).length)
      problems.push(`${at}: no longer accepts ${missing(headTypes, baseTypes).join(', ')}`);
  }
  if (direction === 'response' && baseTypes) {
    if (!headTypes) problems.push(`${at}: may now be any type`);
    else if (missing(baseTypes, headTypes).length)
      problems.push(`${at}: may now be ${missing(baseTypes, headTypes).join(', ')}`);
  }

  const baseValues = allowedValues(base);
  const headValues = allowedValues(head);
  if (direction === 'request' && baseValues) {
    const gone = headValues ? baseValues.filter((v) => !headValues.includes(v)) : [];
    if (gone.length)
      problems.push(`${at}: no longer accepts ${gone.map((v) => JSON.stringify(v)).join(', ')}`);
  }
  if (direction === 'request' && !baseValues && headValues)
    problems.push(`${at}: now accepts only ${headValues.map((v) => JSON.stringify(v)).join(', ')}`);
  if (direction === 'response' && headValues) {
    const added = baseValues ? headValues.filter((v) => !baseValues.includes(v)) : [];
    if (added.length) problems.push(`${at}: may now be ${added.map((v) => JSON.stringify(v)).join(', ')}`);
  }

  if (direction === 'request') {
    // Tighter limits refuse what was accepted before.
    for (const key of ['minimum', 'exclusiveMinimum', 'minLength', 'minItems'] as const)
      if (typeof head[key] === 'number' && (typeof base[key] !== 'number' || head[key] > base[key]))
        problems.push(`${at}: ${key} raised to ${head[key]}`);
    for (const key of ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems'] as const)
      if (typeof head[key] === 'number' && (typeof base[key] !== 'number' || head[key] < base[key]))
        problems.push(`${at}: ${key} lowered to ${head[key]}`);
    if (head.pattern !== undefined && head.pattern !== base.pattern)
      problems.push(`${at}: pattern is now ${text(head.pattern)}`);
    if (head.format !== undefined && head.format !== base.format)
      problems.push(`${at}: format is now ${text(head.format)}`);
  }

  const b = nonNull(base);
  const h = nonNull(head);
  const baseProps = asSchema(b.properties) ?? {};
  const headProps = asSchema(h.properties) ?? {};
  const baseRequired = new Set((b.required as string[] | undefined) ?? []);
  const headRequired = new Set((h.required as string[] | undefined) ?? []);
  if (direction === 'request') {
    for (const name of headRequired)
      if (!baseRequired.has(name)) problems.push(`${at}.${name}: now required`);
    if (h.additionalProperties === false)
      for (const name of Object.keys(baseProps))
        if (!(name in headProps)) problems.push(`${at}.${name}: removed, and unknown fields are refused`);
  } else {
    for (const name of Object.keys(baseProps)) {
      if (!(name in headProps)) problems.push(`${at}.${name}: removed`);
      else if (baseRequired.has(name) && !headRequired.has(name))
        problems.push(`${at}.${name}: may now be missing`);
    }
  }
  for (const [name, baseProp] of Object.entries(baseProps)) {
    const headProp = asSchema(headProps[name]);
    if (headProp) problems.push(...compareSchemas(baseProp as Schema, headProp, direction, `${at}.${name}`));
  }
  const baseItems = asSchema(b.items);
  const headItems = asSchema(h.items);
  if (baseItems && headItems) problems.push(...compareSchemas(baseItems, headItems, direction, `${at}[]`));
  return problems;
}

/** Every breaking change from `base` to `head`, one line each, e.g. "GET /orders/{id} 200 .status: may now be "shipped"". */
export function breakingChanges(base: OpenApi, head: OpenApi): string[] {
  const problems: string[] = [];
  for (const [path, baseItem] of Object.entries(base.paths ?? {})) {
    const headItem = head.paths?.[path];
    if (!headItem) {
      problems.push(`${path}: removed`);
      continue;
    }
    for (const method of METHODS) {
      const baseOp = baseItem[method] as Operation | undefined;
      if (!baseOp) continue;
      const name = `${method.toUpperCase()} ${path}`;
      const headOp = headItem[method] as Operation | undefined;
      if (!headOp) {
        problems.push(`${name}: removed`);
        continue;
      }
      problems.push(...compareOperations(baseOp, headOp, name));
    }
  }
  return problems;
}

function compareOperations(base: Operation, head: Operation, name: string): string[] {
  const problems: string[] = [];
  if (!base.security?.length && head.security?.length) problems.push(`${name}: now needs a token`);

  const key = (p: { name: string; in: string }) => `${p.in}:${p.name.toLowerCase()}`;
  const baseParams = new Map((base.parameters ?? []).map((p) => [key(p), p]));
  for (const param of head.parameters ?? []) {
    const before = baseParams.get(key(param));
    const label = `${name} ${param.in} parameter ${param.name}`;
    if (param.required && !before?.required) problems.push(`${label}: now required`);
    if (before?.schema && param.schema)
      problems.push(...compareSchemas(before.schema, param.schema, 'request', label));
  }

  if (!base.requestBody?.required && head.requestBody?.required)
    problems.push(`${name} request body: now required`);
  for (const [type, media] of Object.entries(base.requestBody?.content ?? {})) {
    const headMedia = head.requestBody?.content?.[type];
    if (!headMedia) problems.push(`${name} request body: ${type} no longer accepted`);
    else if (media.schema && headMedia.schema)
      problems.push(...compareSchemas(media.schema, headMedia.schema, 'request', `${name} request body`));
  }

  for (const [status, response] of Object.entries(base.responses ?? {})) {
    const headResponse = head.responses?.[status];
    if (!headResponse) {
      // A client may depend on a success it was promised; a documented error simply going away is fine.
      if (status.startsWith('2')) problems.push(`${name} ${status}: no longer returned`);
      continue;
    }
    for (const [type, media] of Object.entries(response.content ?? {})) {
      const headMedia = headResponse.content?.[type];
      if (!headMedia) {
        if (status.startsWith('2')) problems.push(`${name} ${status}: no longer returned as ${type}`);
      } else if (media.schema && headMedia.schema) {
        problems.push(
          ...compareSchemas(media.schema, headMedia.schema, 'response', `${name} ${status} body`),
        );
      }
    }
  }
  return problems;
}
