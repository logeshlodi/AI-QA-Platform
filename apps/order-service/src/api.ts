import { z } from 'zod';
import type { AuthConfig } from './auth';
import { placedOrder, productUpsert, SKU_PATTERN } from './contract';
import { API_VERSIONS } from './http-behaviour';
import { PROBLEM_TYPE, problemDetails } from './problem';
import { WEBHOOK_EVENTS, webhookRegistration } from './webhooks';

/**
 * The HTTP API's response shapes and its OpenAPI document. The document is built from the same zod
 * schemas that check requests, so it cannot drift from what the service accepts. The data suite
 * fetches it from GET /openapi.json and checks real responses against it.
 */
export const orderView = z.object({
  id: z.uuid(),
  customerId: z.uuid(),
  status: z.enum(['confirmed', 'rejected']),
  totalCents: z.number().int().nonnegative(),
  currency: z.literal('USD'),
  rejectionReason: z.string().nullable(),
  lines: z
    .array(
      z.object({
        sku: z.string().min(1),
        quantity: z.number().int().min(1),
        unitPriceCents: z.number().int().min(1),
      }),
    )
    .min(1),
});

export const orderAccepted = z.object({ orderId: z.uuid(), status: z.literal('accepted') });
export const productView = productUpsert.extend({ sku: z.string().min(1) });
export const apiError = z.object({ error: z.string().min(1) });
export const customerOrders = z.object({
  orders: z.array(
    z.object({
      id: z.uuid(),
      status: z.enum(['confirmed', 'rejected']),
      totalCents: z.number().int().nonnegative(),
      currency: z.literal('USD'),
      createdAt: z.iso.datetime({ offset: true }),
    }),
  ),
  next: z.string().min(1).optional(),
});
export const orderPending = z.object({ orderId: z.uuid(), status: z.literal('pending') });
export const productImport = z.object({
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  refused: z.array(z.object({ line: z.number().int().min(2), reason: z.string().min(1) })),
});
export const health = z.object({ ready: z.boolean() });
export const partnerStock = z.object({ sku: z.string().min(1), stock: z.number().int().nonnegative() });
export const partnerMtlsStock = partnerStock.extend({ client: z.string().min(1) });
export const partnerStockUpdate = productUpsert.pick({ stock: true }).strict();
export const liveness = z.object({ live: z.literal(true) });
export const webhookView = z.object({
  id: z.uuid(),
  url: z.url(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  secret: z.string().regex(/^whsec_[A-Za-z0-9+/=]+$/),
});

const graphQlError = z.object({
  message: z.string(),
  path: z.array(z.union([z.string(), z.number()])).optional(),
  locations: z.array(z.object({ line: z.number(), column: z.number() })).optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export const graphQlRequest = z.object({
  query: z.string().optional(),
  variables: z.record(z.string(), z.unknown()).nullable().optional(),
  operationName: z.string().nullable().optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export const graphQlResponse = z.object({
  data: z.record(z.string(), z.unknown()).nullable().optional(),
  errors: z.array(graphQlError).optional(),
});

export type OrderView = z.infer<typeof orderView>;
export type OrderAccepted = z.infer<typeof orderAccepted>;
export type ProductView = z.infer<typeof productView>;

type Io = 'input' | 'output';
/** zod to JSON Schema 2020-12, which is what OpenAPI 3.1 uses; the top-level $schema key is dropped. */
function schema(type: z.ZodType, io: Io = 'output'): Record<string, unknown> {
  const generated = z.toJSONSchema(type, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  delete generated.$schema;
  return generated;
}

const json = (type: z.ZodType, description: string, io: Io = 'output') => ({
  description,
  content: { 'application/json': { schema: schema(type, io) } },
});

/** An error answer: `{ error }`, or problem details (RFC 9457) to a client that asks for them. */
const error = (description: string) => ({
  description,
  content: {
    'application/json': { schema: schema(apiError) },
    [PROBLEM_TYPE]: { schema: schema(problemDetails) },
  },
});

/** Headers every quota-counted answer carries, and the ones a 429 adds. */
const rateLimitHeaders = {
  'RateLimit-Limit': { description: 'Requests allowed per window', schema: { type: 'integer' } },
  'RateLimit-Remaining': { description: 'Requests left in this window', schema: { type: 'integer' } },
  'RateLimit-Reset': { description: 'Seconds until the window starts again', schema: { type: 'integer' } },
};
const tooMany = {
  ...error('This x-client-id has used its quota for the window (Retry-After)'),
  headers: { ...rateLimitHeaders, 'Retry-After': { schema: { type: 'integer' } } },
};
const etag = {
  ETag: { description: 'Send it back in If-None-Match to get 304', schema: { type: 'string' } },
};
const notModified = { description: 'Unchanged since the ETag sent in If-None-Match', headers: etag };
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const ifNoneMatch = { name: 'If-None-Match', in: 'header', schema: { type: 'string' } };
const retryAfter = {
  'Retry-After': { description: 'Seconds to wait before asking again', schema: { type: 'integer' } },
};
const skuParam = {
  name: 'sku',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: SKU_PATTERN },
};

export interface DocumentOptions {
  serverUrl?: string;
  /** When product writes need a token, the document says so and lists the 401 and 403 answers. */
  auth?: AuthConfig;
}

export function openApiDocument({ serverUrl, auth }: DocumentOptions = {}) {
  const refusals = auth
    ? {
        '401': error('No token, or a token that is invalid, expired, or for another audience'),
        '403': error('A valid token without the catalog-admin role'),
      }
    : {};
  return {
    openapi: '3.1.0',
    info: {
      title: 'Order service',
      version: '1.0.0',
      description:
        'The system under test for the data and messaging suites. Orders placed here go through Kafka; ' +
        'their outcome is read back with GET /orders/{id}.',
    },
    ...(serverUrl ? { servers: [{ url: serverUrl }] } : {}),
    'x-api-versions': {
      description:
        'Every route also answers under /v1, and to an api-version header. Answers carry api-version. ' +
        'Any other version is refused with 400.',
      supported: [...API_VERSIONS],
    },
    'x-rate-limit': {
      description:
        'A client that sends x-client-id has a quota per window, reported in RateLimit-* headers; past it, 429.',
    },
    paths: {
      '/health': {
        get: {
          operationId: 'health',
          summary: 'Whether the service is connected and ready',
          responses: { '200': json(health, 'Ready'), '503': json(health, 'Not ready yet') },
        },
      },
      '/livez': {
        get: {
          operationId: 'liveness',
          summary: 'The process answers: restarting it would not help',
          responses: { '200': json(liveness, 'Alive') },
        },
      },
      '/readyz': {
        get: {
          operationId: 'readiness',
          summary: 'Ready to take orders: false while starting and while shutting down',
          responses: { '200': json(health, 'Ready'), '503': json(health, 'Not ready, or shutting down') },
        },
      },
      '/orders': {
        post: {
          operationId: 'placeOrder',
          summary: 'Place an order; the outcome follows asynchronously',
          requestBody: { required: true, ...json(placedOrder, 'The order', 'input') },
          responses: {
            '202': {
              ...json(orderAccepted, 'Accepted and published to orders.placed'),
              headers: {
                Location: {
                  description: 'The status resource to poll: /orders/{id}/status',
                  schema: { type: 'string' },
                },
                ...retryAfter,
              },
            },
            '400': error('Not JSON, or not a valid order (including a total that does not match its lines)'),
            '413': error('Request body over 64 KB'),
            '503': error('The service is still starting, or Kafka is unavailable (Retry-After)'),
          },
        },
      },
      '/graphql': {
        post: {
          operationId: 'graphql',
          summary: 'GraphQL: queries and mutations (subscriptions: WebSocket /graphql, graphql-transport-ws)',
          description:
            'The schema is in src/graphql.ts (SDL). Depth and cost are limited; automatic persisted queries are supported.',
          requestBody: { required: true, ...json(graphQlRequest, 'A GraphQL request', 'input') },
          responses: {
            '200': json(
              graphQlResponse,
              'Executed (errors, if any, are in the body), or a persisted query not found',
            ),
            '400': json(
              graphQlResponse,
              'Not parsed or not valid, over a limit, or a persisted query whose hash does not match',
            ),
          },
        },
      },
      '/graphql/schema': {
        get: {
          operationId: 'graphqlSchema',
          summary: 'The GraphQL schema as SDL, so tools need not introspect deeply',
          responses: {
            '200': { description: 'The SDL', content: { 'text/plain': { schema: { type: 'string' } } } },
          },
        },
      },
      '/orders/{id}': {
        get: {
          operationId: 'getOrder',
          summary: 'An order and its outcome',
          parameters: [idParam, ifNoneMatch],
          responses: {
            '200': { ...json(orderView, 'The order'), headers: etag },
            '304': notModified,
            '404': error('No order with that id'),
            '429': tooMany,
            '503': error('The database is unavailable for a moment (Retry-After)'),
          },
        },
      },
      '/orders/{id}/status': {
        get: {
          operationId: 'orderStatus',
          summary: 'Poll an order accepted with 202 until it is decided',
          parameters: [idParam],
          responses: {
            '200': {
              ...json(orderPending, 'Still being decided; ask again after Retry-After'),
              headers: retryAfter,
            },
            '303': {
              description: 'Decided: the order is at Location',
              headers: { Location: { description: '/orders/{id}', schema: { type: 'string' } } },
            },
            '404': error('No order with that id was accepted by this instance, or it was too long ago'),
          },
        },
      },
      '/customers/{id}/orders': {
        get: {
          operationId: 'listCustomerOrders',
          summary: "A customer's orders, newest first, a page at a time",
          parameters: [
            idParam,
            ifNoneMatch,
            {
              name: 'limit',
              in: 'query',
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
            {
              name: 'after',
              in: 'query',
              description: 'The `next` of the previous page (it only works with the same sort)',
              schema: { type: 'string' },
            },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['confirmed', 'rejected'] } },
            {
              name: 'sort',
              in: 'query',
              description: '-createdAt: newest first; createdAt: oldest first',
              schema: { type: 'string', enum: ['-createdAt', 'createdAt'], default: '-createdAt' },
            },
          ],
          responses: {
            '200': {
              ...json(customerOrders, 'One page; `next` is there when there are more'),
              headers: {
                ...etag,
                Link: {
                  description: 'rel="next": the next page, when there is one',
                  schema: { type: 'string' },
                },
              },
            },
            '304': notModified,
            '400': error(
              'An unknown parameter, limit, status or sort out of range, or a cursor this service did not write or wrote for the other sort',
            ),
            '429': tooMany,
            '503': error('The database is unavailable for a moment (Retry-After)'),
          },
        },
      },
      '/products/{sku}': {
        get: {
          operationId: 'getProduct',
          summary: 'A product, with the ETag a conditional write names',
          parameters: [skuParam, ifNoneMatch],
          responses: {
            '200': { ...json(productView, 'The product'), headers: etag },
            '304': notModified,
            '404': error('No product with that sku'),
          },
        },
        put: {
          operationId: 'upsertProduct',
          summary: 'Create a product, or replace its name, price and stock',
          ...(auth ? { security: [{ catalogAdmin: [] }] } : {}),
          parameters: [
            skuParam,
            {
              name: 'If-Match',
              in: 'header',
              description: 'Replace only the version with this ETag (from GET); * means "only if it exists"',
              schema: { type: 'string' },
            },
            {
              name: 'If-None-Match',
              in: 'header',
              description: '* creates only: refused with 412 when the product exists',
              schema: { type: 'string', enum: ['*'] },
            },
          ],
          requestBody: { required: true, ...json(productUpsert, 'The product', 'input') },
          responses: {
            '200': { ...json(productView, 'Replaced'), headers: etag },
            '201': { ...json(productView, 'Created'), headers: etag },
            '400': error('Not a valid product, or If-None-Match other than *'),
            '412': error('If-Match names an older version, or If-None-Match: * and the product exists'),
            '413': error('Request body over 64 KB'),
            ...refusals,
          },
        },
      },
      '/products/import': {
        post: {
          operationId: 'importProducts',
          summary: 'Create or replace many products from a CSV file',
          ...(auth ? { security: [{ catalogAdmin: [] }] } : {}),
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: {
                      type: 'string',
                      contentMediaType: 'text/csv',
                      description: 'Header line sku,name,priceCents,stock, then one product a line',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': json(
              productImport,
              'The good lines written in one transaction; the others refused by line',
            ),
            '400': error('Not multipart, no file, or not the expected header line'),
            '413': error('Upload over 1 MB'),
            '415': error('Not multipart/form-data'),
            ...refusals,
          },
        },
      },
      '/orders/{id}/events': {
        get: {
          operationId: 'orderEvents',
          summary: "Server-Sent Events: the order's status as it changes, until it is decided",
          parameters: [idParam],
          responses: {
            '200': {
              description:
                'A `status` event with pending, then confirmed or rejected, and the stream ends; ' +
                'a `timeout` event after 30 s undecided.',
              content: { 'text/event-stream': { schema: { type: 'string' } } },
            },
          },
        },
      },
      '/webhooks': {
        post: {
          operationId: 'registerWebhook',
          summary: 'Have order decisions POSTed to a URL, signed the Standard Webhooks way',
          ...(auth ? { security: [{ catalogAdmin: [] }] } : {}),
          requestBody: {
            required: true,
            ...json(webhookRegistration, 'Where to deliver, and which events', 'input'),
          },
          responses: {
            '201': json(webhookView, 'Registered; the secret is shown this once'),
            '400': error('Not a valid registration, or a host the service may not call'),
            '404': error('Webhooks are turned off on this service'),
            '409': error('Too many webhooks registered'),
            ...refusals,
          },
        },
      },
      '/partner/stock/{sku}': {
        get: {
          operationId: 'partnerGetStock',
          summary: "A product's stock, for a partner holding an API key",
          description:
            'The key goes in exactly one place: the X-API-Key header, the api_key query parameter or the ' +
            'api_key cookie. Two keys can be live at once while a partner rotates; a retired key is refused ' +
            'with its date. Each key has its own quota, reported in RateLimit-* headers.',
          security: [{ partnerKeyHeader: [] }, { partnerKeyQuery: [] }, { partnerKeyCookie: [] }],
          parameters: [skuParam],
          responses: {
            '200': { ...json(partnerStock, 'The stock'), headers: rateLimitHeaders },
            '400': error('The API key was sent in more than one place'),
            '401': error('No API key, an unknown one, or a retired one (WWW-Authenticate: ApiKey)'),
            '404': error('No product with that sku'),
            '429': {
              ...error('This key has used its quota for the window (Retry-After)'),
              headers: { ...rateLimitHeaders, 'Retry-After': { schema: { type: 'integer' } } },
            },
          },
        },
        put: {
          operationId: 'partnerSetStock',
          summary: "Set a product's stock, in a request signed with the partner's key (AIQA-HMAC-SHA256)",
          description:
            'Signed like AWS Signature Version 4: a canonical request (method, path, sorted query, the ' +
            'signed headers, the SHA-256 of the body), a string to sign with the date and scope ' +
            '<yyyymmdd>/partner/aiqa_request, and a key derived per day. SignedHeaders must include host, ' +
            'x-aiqa-date and x-aiqa-nonce; a date over 300 s from the server clock, or a nonce used before, ' +
            'is refused.',
          security: [{ partnerSignature: [] }],
          parameters: [
            skuParam,
            {
              name: 'x-aiqa-date',
              in: 'header',
              required: true,
              schema: { type: 'string', example: '20261221T093000Z' },
            },
            {
              name: 'x-aiqa-nonce',
              in: 'header',
              required: true,
              schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{16,64}$' },
            },
          ],
          requestBody: { required: true, ...json(partnerStockUpdate, 'The new stock', 'input') },
          responses: {
            '200': json(partnerStock, 'Set'),
            '400': error('Not JSON, or not a valid stock count'),
            '401': error('Not signed, signed wrongly, too old or too new, or a nonce used before'),
            '404': error('No product with that sku'),
            '413': error('Request body over 64 KB'),
          },
        },
      },
      '/partner/mtls/stock/{sku}': {
        get: {
          operationId: 'partnerMtlsGetStock',
          summary: "A product's stock, for a partner that signs in with a client certificate (mutual TLS)",
          description:
            'Reached through the TLS edge on port 8444, which refuses during the handshake any certificate ' +
            'not issued by the partner CA. The service then allows only listed certificate names (CN). ' +
            'Called directly, without the edge, it is refused with 401.',
          security: [{ partnerClientCertificate: [] }],
          parameters: [skuParam],
          responses: {
            '200': json(partnerMtlsStock, 'The stock, and the certificate name it was read for'),
            '401': error('Not through the mutual TLS edge, so no verified client certificate'),
            '403': error('A certificate from the partner CA whose name may not read stock'),
            '404': error('No product with that sku'),
          },
        },
      },
      '/partner/legacy/stock/{sku}': {
        get: {
          operationId: 'partnerLegacyGetStock',
          summary: "A product's stock, for an older partner system that signs in with HTTP Digest",
          description:
            'RFC 7616 with algorithm SHA-256 and qop=auth only. A nonce older than 300 s is answered with ' +
            'stale=true and a new one; a nonce count that does not go up is a replay.',
          security: [{ partnerDigest: [] }],
          parameters: [skuParam],
          responses: {
            '200': json(partnerStock, 'The stock'),
            '400': error('The digest uri is not the request URI'),
            '401': error(
              'No digest credentials, wrong ones, a stale or foreign nonce, or a nonce count reused',
            ),
            '404': error('No product with that sku'),
          },
        },
      },
      '/webhooks/{id}': {
        delete: {
          operationId: 'deleteWebhook',
          summary: 'Stop delivering to a webhook',
          ...(auth ? { security: [{ catalogAdmin: [] }] } : {}),
          parameters: [idParam],
          responses: {
            '204': { description: 'Deleted' },
            '404': error('No webhook with that id'),
            ...refusals,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        partnerKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        partnerKeyQuery: { type: 'apiKey', in: 'query', name: 'api_key' },
        partnerKeyCookie: { type: 'apiKey', in: 'cookie', name: 'api_key' },
        partnerSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'Authorization',
          description:
            'AIQA-HMAC-SHA256 Credential=<key id>/<yyyymmdd>/partner/aiqa_request, SignedHeaders=<list>, Signature=<hex>',
        },
        partnerDigest: { type: 'http', scheme: 'digest' },
        partnerClientCertificate: {
          type: 'mutualTLS',
          description: 'A client certificate from the partner CA, at the TLS edge (port 8444)',
        },
        ...(auth
          ? {
              catalogAdmin: {
                type: 'oauth2',
                description:
                  'A Keycloak access token for this service (audience order-service) with the catalog-admin realm role. ' +
                  'A DPoP-bound token (cnf.jkt) is sent as "Authorization: DPoP <token>" with a DPoP proof header (RFC 9449).',
                flows: {
                  clientCredentials: { tokenUrl: `${auth.issuer}/protocol/openid-connect/token`, scopes: {} },
                },
              },
            }
          : {}),
      },
    },
  };
}
