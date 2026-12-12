import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { z } from 'zod';

/**
 * Bi-directional contract checks: a consumer's pact compared with the provider's published document
 * (OpenAPI for HTTP, AsyncAPI for events) without running the provider. The provider check replays
 * the pact against the real service; this one answers earlier and cheaper whether what the consumer
 * wrote down is something the provider has promised at all.
 *
 * What counts as compatible, per direction:
 *  - What the consumer sends (a request that expects success) must satisfy the provider's schema in
 *    full: the provider will check all of it.
 *  - What the consumer expects back may be a subset: a pact lists only the fields the consumer reads.
 *    So `required` is ignored, but every field the consumer expects must be one the provider documents,
 *    with a value its schema allows.
 */

const ajv = addFormats(new Ajv2020({ allErrors: true, strict: false }));
const compiled = new WeakMap<object, ValidateFunction>();

function validator(schema: object): ValidateFunction {
  let validate = compiled.get(schema);
  if (!validate) {
    validate = ajv.compile(schema);
    compiled.set(schema, validate);
  }
  return validate;
}

/** The problems with `value` against `schema`, each "at /path: message"; none means it is valid. */
function problemsWith(schema: object, value: unknown, where: string): string[] {
  const validate = validator(schema);
  if (validate(value)) return [];
  return (validate.errors ?? []).map(
    (e) =>
      `${where} ${e.instancePath || '/'}: ${e.message ?? 'invalid'}` +
      (e.keyword === 'additionalProperties'
        ? ` (${(e.params as { additionalProperty: string }).additionalProperty})`
        : ''),
  );
}

/**
 * The schema a consumer's expected response is checked with: nothing is required (the consumer may
 * read fewer fields), and nothing undocumented is allowed (it must not rely on a field the provider
 * never promised).
 */
export function relaxed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(relaxed);
  if (schema === null || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'required') continue;
    out[key] =
      key === 'properties'
        ? Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, relaxed(v)]))
        : relaxed(value);
  }
  if ('properties' in out && !('additionalProperties' in out)) out.additionalProperties = false;
  return out;
}

const body = z.object({ content: z.unknown(), contentType: z.string().optional() }).optional();
const httpInteraction = z.object({
  type: z.literal('Synchronous/HTTP'),
  description: z.string(),
  request: z.object({
    method: z.string(),
    path: z.string(),
    headers: z.record(z.string(), z.array(z.string())).optional(),
    body,
  }),
  response: z.object({ status: z.number().int(), body }),
});
const messageInteraction = z.object({
  type: z.literal('Asynchronous/Messages'),
  description: z.string(),
  contents: z.object({ content: z.unknown(), contentType: z.string().optional() }),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export const pactFile = z.object({
  consumer: z.object({ name: z.string() }),
  provider: z.object({ name: z.string() }),
  interactions: z.array(z.looseObject({ type: z.string(), description: z.string() })),
});
export type PactFile = z.infer<typeof pactFile>;

interface Operation {
  parameters?: { name: string; in: string; schema?: object }[];
  requestBody?: { content?: Record<string, { schema?: object }> };
  responses: Record<string, { content?: Record<string, { schema?: object }> }>;
  security?: unknown[];
}
export interface OpenApiPaths {
  paths: Record<string, Record<string, unknown>>;
}

/** The document's path template that `path` falls under, with the values of its parameters. */
function matchPath(
  paths: string[],
  path: string,
): { template: string; params: Record<string, string> } | undefined {
  const segments = path.split('/');
  const isParam = (part: string) => part.startsWith('{') && part.endsWith('}');
  // A literal template (/orders/events) wins over one with a parameter in the same place.
  const paramCount = (template: string) => template.split('/').filter(isParam).length;
  const ranked = [...paths].sort((a, b) => paramCount(a) - paramCount(b));
  // Compared segment by segment rather than through a regular expression built from the template,
  // because every parameter in these documents is a whole path segment.
  for (const template of ranked) {
    const parts = template.split('/');
    if (parts.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const fits = parts.every((part, i) => {
      const segment = segments[i]!;
      if (!isParam(part)) return part === segment;
      if (segment === '') return false;
      params[part.slice(1, -1)] = decodeURIComponent(segment);
      return true;
    });
    if (fits) return { template, params };
  }
  return undefined;
}

const mediaType = (contentType: string | undefined) =>
  (contentType ?? 'application/json').split(';')[0]!.trim();

/** Every way the consumer's HTTP interactions go beyond what the OpenAPI document promises. */
export function checkHttpPact(pact: PactFile, document: OpenApiPaths): string[] {
  const problems: string[] = [];
  for (const raw of pact.interactions) {
    if (raw.type !== 'Synchronous/HTTP') continue;
    const { description, request, response } = httpInteraction.parse(raw);
    const say = (problem: string) =>
      problems.push(`"${description}" (${request.method} ${request.path}): ${problem}`);
    const found = matchPath(Object.keys(document.paths), request.path);
    if (!found) {
      say('no path in the document matches');
      continue;
    }
    const operation = document.paths[found.template]?.[request.method.toLowerCase()] as Operation | undefined;
    if (!operation) {
      say(`${found.template} has no ${request.method} operation`);
      continue;
    }
    for (const parameter of operation.parameters ?? []) {
      const value = found.params[parameter.name];
      if (parameter.in === 'path' && value !== undefined && parameter.schema)
        problemsWith(parameter.schema, value, `path parameter ${parameter.name}`).forEach(say);
    }
    const succeeds = response.status >= 200 && response.status < 300;
    // A request the consumer expects to be refused may break the schema on purpose; only one it
    // expects to succeed has to be valid.
    if (succeeds && request.body !== undefined) {
      const type = mediaType(request.body.contentType);
      const schema = operation.requestBody?.content?.[type]?.schema;
      if (!schema) say(`the document takes no ${type} request body`);
      else problemsWith(schema, request.body.content, 'request body').forEach(say);
    }
    if (succeeds && operation.security?.length) {
      const headers = Object.keys(request.headers ?? {}).map((h) => h.toLowerCase());
      if (!headers.includes('authorization')) say('the operation needs a token and the consumer sends none');
    }
    const documented = operation.responses[String(response.status)];
    if (!documented) {
      say(`status ${response.status} is not documented (${Object.keys(operation.responses).join(', ')})`);
      continue;
    }
    if (response.body !== undefined) {
      const type = mediaType(response.body.contentType);
      const schema = documented.content?.[type]?.schema;
      if (!schema) say(`status ${response.status} documents no ${type} body`);
      else
        problemsWith(relaxed(schema) as object, response.body.content, `${response.status} body`).forEach(
          say,
        );
    }
  }
  return problems;
}

export interface AsyncApiChannels {
  channels: Record<string, { address: string; messages: Record<string, { $ref: string }> }>;
  operations: Record<string, { action: string; channel: { $ref: string } }>;
  components: { messages: Record<string, { payload: object }> };
}

/** Every way the consumer's message interactions go beyond what the AsyncAPI document promises. */
export function checkMessagePact(pact: PactFile, document: AsyncApiChannels): string[] {
  const problems: string[] = [];
  for (const raw of pact.interactions) {
    if (raw.type !== 'Asynchronous/Messages') continue;
    const { description, contents, metadata } = messageInteraction.parse(raw);
    const topic = metadata?.topic;
    const say = (problem: string) => problems.push(`"${description}" (${String(topic)}): ${problem}`);
    if (typeof topic !== 'string') {
      say('the message names no topic in its metadata');
      continue;
    }
    const entry = Object.entries(document.channels).find(([, channel]) => channel.address === topic);
    if (!entry) {
      say('no channel in the document has this address');
      continue;
    }
    const [id, channel] = entry;
    const sends = Object.values(document.operations).some(
      (o) => o.action === 'send' && o.channel.$ref === `#/channels/${id}`,
    );
    if (!sends) say('the provider does not send on this channel');
    // Any of the channel's messages may be the one; the consumer's must fit at least one.
    const results = Object.values(channel.messages).map((ref) => {
      const name = ref.$ref.split('/').pop()!;
      const message = document.components.messages[name];
      return message
        ? problemsWith(relaxed(message.payload) as object, contents.content, 'payload')
        : [`no message ${name}`];
    });
    if (!results.some((r) => r.length === 0)) results.flat().forEach(say);
  }
  return problems;
}
