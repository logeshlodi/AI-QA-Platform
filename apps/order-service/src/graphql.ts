/**
 * The order service's GraphQL API, beside the REST one: POST /graphql for queries and mutations,
 * and WebSocket /graphql (graphql-transport-ws) for subscriptions. It reads and writes through the
 * same functions as REST, so both APIs answer the same way. What it adds is what GraphQL needs and
 * REST does not:
 *
 *   - depth and cost limits, so one request cannot ask for an unbounded tree: depth at most
 *     MAX_DEPTH, and a cost (one per field, times `first` for a list) at most MAX_COST, checked
 *     before anything runs;
 *   - automatic persisted queries (the Apollo protocol): a client sends a query's SHA-256 and, the
 *     first time, the query with it; the hash must match the query;
 *   - field-level authorisation: Product.stock and the setStock mutation need the catalog-admin
 *     role, the rest is public; a field the caller may not see is null with a FORBIDDEN error at its
 *     path, and the rest of the answer still comes back.
 *
 * GET /graphql/schema answers the SDL, so tools need not introspect deeply (which the depth limit
 * refuses past MAX_DEPTH levels).
 *
 * Errors carry extensions.code: BAD_USER_INPUT, DEPTH_LIMIT, COST_LIMIT, PERSISTED_QUERY_NOT_FOUND,
 * PERSISTED_QUERY_HASH_MISMATCH, UNAUTHENTICATED, FORBIDDEN, NOT_FOUND.
 */
import { createHash } from 'node:crypto';
import {
  buildSchema,
  execute,
  getOperationAST,
  GraphQLError,
  Kind,
  parse,
  specifiedRules,
  subscribe,
  validate,
  type ASTVisitor,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type GraphQLSchema,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';
import type { AuthResult } from './auth';

export const MAX_DEPTH = 6;
export const MAX_COST = 1000;
const DEFAULT_PAGE = 20;
const MAX_PAGE = 100;

export const SDL = /* GraphQL */ `
  "A product in the catalogue."
  type Product {
    sku: ID!
    name: String!
    priceCents: Int!
    "How many are in stock: catalog-admin only."
    stock: Int
  }

  type OrderLine {
    sku: ID!
    quantity: Int!
    unitPriceCents: Int!
    "The product as it is now (its price may have changed since the order)."
    product: Product
  }

  enum OrderStatus {
    PENDING
    CONFIRMED
    REJECTED
  }

  type Order {
    id: ID!
    customerId: ID!
    status: OrderStatus!
    totalCents: Int!
    currency: String!
    rejectionReason: String
    lines: [OrderLine!]!
  }

  type OrderAccepted {
    orderId: ID!
    status: String!
  }

  type OrderStatusEvent {
    orderId: ID!
    status: OrderStatus!
    rejectionReason: String
  }

  input OrderLineInput {
    sku: ID!
    quantity: Int!
    unitPriceCents: Int!
  }

  input PlaceOrderInput {
    id: ID!
    customerId: ID!
    currency: String!
    lines: [OrderLineInput!]!
  }

  type Query {
    product(sku: ID!): Product
    "At most 100 at a time; the default is 20."
    products(first: Int = 20): [Product!]!
    "An order once it is decided; null while it is still pending (see Subscription.orderStatus)."
    order(id: ID!): Order
  }

  type Mutation {
    "Places an order; it is decided asynchronously (Subscription.orderStatus, or Query.order)."
    placeOrder(input: PlaceOrderInput!): OrderAccepted!
    "Sets a product's stock: catalog-admin only."
    setStock(sku: ID!, stock: Int!): Product!
  }

  type Subscription {
    "The order's status now, then each change until it is decided."
    orderStatus(id: ID!): OrderStatusEvent!
  }
`;

export interface ProductData {
  sku: string;
  name: string;
  priceCents: number;
  stock: number;
}

export interface OrderData {
  id: string;
  customerId: string;
  status: 'pending' | 'confirmed' | 'rejected';
  totalCents: number;
  currency: string;
  rejectionReason?: string | null;
  lines: { sku: string; quantity: number; unitPriceCents: number }[];
}

/** What the API reads and writes through: the service's own functions, or fakes in unit tests. */
export interface GraphQlDeps {
  readProduct(sku: string): Promise<ProductData | undefined>;
  listProducts(limit: number): Promise<ProductData[]>;
  setStock(sku: string, stock: number): Promise<ProductData | undefined>;
  readOrder(id: string): Promise<OrderData | undefined>;
  /** Validates and takes the order as POST /orders does; throws GraphQLError when it cannot. */
  placeOrder(input: unknown): Promise<{ orderId: string; status: string }>;
  /** The service's bearer-token check, or undefined when auth is off (everything allowed). */
  authorize?: (authorization: string | undefined, role: string) => Promise<AuthResult>;
  /** How often a subscription looks at an undecided order, in ms (default 200). */
  pollMs?: number;
}

interface Context {
  authorization?: string;
  deps: GraphQlDeps;
}

const error = (message: string, code: string, extra: Record<string, unknown> = {}) =>
  new GraphQLError(message, { extensions: { code, ...extra } });

/** Throws UNAUTHENTICATED or FORBIDDEN unless the caller holds `role` (or auth is off). */
async function requireRole(context: Context, role: string): Promise<void> {
  if (!context.deps.authorize) return;
  const decision = await context.deps.authorize(context.authorization, role);
  if (decision.ok) return;
  throw decision.status === 403
    ? error(`this needs the ${role} role`, 'FORBIDDEN')
    : error(decision.description, 'UNAUTHENTICATED');
}

const statusOf = (s: string) => s.toUpperCase();

function resolvers() {
  return {
    Query: {
      product: (_: unknown, { sku }: { sku: string }, c: Context) => c.deps.readProduct(sku),
      products: (_: unknown, { first }: { first: number }, c: Context) => {
        if (first < 1 || first > MAX_PAGE)
          throw error(`first must be between 1 and ${MAX_PAGE}`, 'BAD_USER_INPUT');
        return c.deps.listProducts(first);
      },
      order: async (_: unknown, { id }: { id: string }, c: Context) => {
        const order = await c.deps.readOrder(id);
        return order && { ...order, status: statusOf(order.status) };
      },
    },
    Mutation: {
      placeOrder: (_: unknown, { input }: { input: unknown }, c: Context) => c.deps.placeOrder(input),
      setStock: async (_: unknown, { sku, stock }: { sku: string; stock: number }, c: Context) => {
        await requireRole(c, 'catalog-admin');
        if (stock < 0) throw error('stock cannot be negative', 'BAD_USER_INPUT');
        const product = await c.deps.setStock(sku, stock);
        if (!product) throw error(`no product ${sku}`, 'NOT_FOUND');
        return product;
      },
    },
    Subscription: {
      orderStatus: {
        subscribe: (_: unknown, { id }: { id: string }, c: Context) => orderStatusEvents(c.deps, id),
        resolve: (event: unknown) => event,
      },
    },
    Product: {
      stock: async (product: ProductData, _: unknown, c: Context) => {
        await requireRole(c, 'catalog-admin');
        return product.stock;
      },
    },
    OrderLine: {
      product: (line: { sku: string }, _: unknown, c: Context) => c.deps.readProduct(line.sku),
    },
  };
}

/** The order's status now, then each change, ending once it is decided (or after 30 s undecided). */
async function* orderStatusEvents(deps: GraphQlDeps, id: string) {
  const started = Date.now();
  let last = '';
  for (;;) {
    const order = await deps.readOrder(id);
    const status = order?.status ?? 'pending';
    if (status !== last) {
      last = status;
      yield { orderId: id, status: statusOf(status), rejectionReason: order?.rejectionReason ?? null };
    }
    if (order && order.status !== 'pending') return;
    if (Date.now() - started > 30_000) throw error('the order was not decided within 30 s', 'TIMEOUT');
    await new Promise((r) => setTimeout(r, deps.pollMs ?? 200));
  }
}

/** The schema with its resolvers attached (graphql-js reads them from the fields). */
export function buildOrderSchema(): GraphQLSchema {
  const schema = buildSchema(SDL);
  const all = resolvers() as Record<string, Record<string, unknown>>;
  for (const [typeName, fields] of Object.entries(all)) {
    const type = schema.getType(typeName) as unknown as {
      getFields(): Record<string, Record<string, unknown>>;
    };
    for (const [fieldName, resolver] of Object.entries(fields)) {
      const field = type.getFields()[fieldName]!;
      if (typeof resolver === 'function') field.resolve = resolver;
      else Object.assign(field, resolver);
    }
  }
  return schema;
}

/**
 * Depth and cost of one operation, walking fragments where they are spread. A list field's cost is
 * multiplied by its `first` argument (a literal or a variable), or by the default page.
 */
export function measure(
  document: DocumentNode,
  variables: Record<string, unknown> = {},
  operationName?: string,
): { depth: number; cost: number } {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of document.definitions)
    if (d.kind === Kind.FRAGMENT_DEFINITION) fragments.set(d.name.value, d);
  const operation = getOperationAST(document, operationName);
  if (!operation) return { depth: 0, cost: 0 };

  const pageOf = (field: FieldNode): number => {
    const arg = field.arguments?.find((a) => a.name.value === 'first');
    if (!arg) return field.name.value === 'products' ? DEFAULT_PAGE : 1;
    if (arg.value.kind === Kind.INT) return Number(arg.value.value);
    if (arg.value.kind === Kind.VARIABLE) return Number(variables[arg.value.name.value] ?? DEFAULT_PAGE);
    return DEFAULT_PAGE;
  };

  const walk = (set: SelectionSetNode, depth: number, seen: Set<string>): { depth: number; cost: number } => {
    let deepest = depth;
    let cost = 0;
    for (const selection of set.selections) {
      if (selection.kind === Kind.FIELD) {
        // __typename is free; introspection (__schema, __type) counts like any field, so a deep
        // ofType chain cannot get past the limit. The SDL is at GET /graphql/schema instead.
        if (selection.name.value === '__typename') continue;
        const page = pageOf(selection);
        if (selection.selectionSet) {
          const inner = walk(selection.selectionSet, depth + 1, seen);
          deepest = Math.max(deepest, inner.depth);
          cost += page * (1 + inner.cost);
        } else {
          deepest = Math.max(deepest, depth);
          cost += 1;
        }
      } else {
        const inner =
          selection.kind === Kind.INLINE_FRAGMENT
            ? selection.selectionSet
            : seen.has(selection.name.value)
              ? undefined // a fragment that spreads itself is refused by graphql's own rules
              : fragments.get(selection.name.value)?.selectionSet;
        if (!inner) continue;
        const next =
          selection.kind === Kind.FRAGMENT_SPREAD ? new Set([...seen, selection.name.value]) : seen;
        const measured = walk(inner, depth, next);
        deepest = Math.max(deepest, measured.depth);
        cost += measured.cost;
      }
    }
    return { depth: deepest, cost };
  };
  return walk(operation.selectionSet, 1, new Set());
}

export interface GraphQlRequest {
  query?: string;
  variables?: Record<string, unknown> | null;
  operationName?: string | null;
  extensions?: { persistedQuery?: { version?: number; sha256Hash?: string } };
}

export interface GraphQlHttpResult {
  status: number;
  body: {
    data?: unknown;
    errors?: { message: string; path?: readonly (string | number)[]; extensions?: Record<string, unknown> }[];
  };
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const failure = (status: number, message: string, code: string): GraphQlHttpResult => ({
  status,
  body: { errors: [{ message, extensions: { code } }] },
});

/** The limits as a validation rule, so they run with graphql's own checks, before execution. */
const limitsRule =
  (variables: Record<string, unknown>, operationName?: string) =>
  (context: ValidationContext): ASTVisitor => ({
    Document: {
      leave(document) {
        const { depth, cost } = measure(document, variables, operationName);
        if (depth > MAX_DEPTH)
          context.reportError(
            error(`the query is ${depth} levels deep; at most ${MAX_DEPTH} are allowed`, 'DEPTH_LIMIT', {
              depth,
              limit: MAX_DEPTH,
            }),
          );
        if (cost > MAX_COST)
          context.reportError(
            error(`the query would cost ${cost}; at most ${MAX_COST} is allowed`, 'COST_LIMIT', {
              cost,
              limit: MAX_COST,
            }),
          );
      },
    },
  });

/** Everything POST /graphql does, without HTTP: persisted queries, parsing, limits, execution. */
export function createGraphQl(deps: GraphQlDeps, schema = buildOrderSchema()) {
  // Persisted queries by hash; bounded, oldest out first, so an attacker cannot fill memory.
  const persisted = new Map<string, string>();
  const remember = (hash: string, query: string) => {
    persisted.set(hash, query);
    if (persisted.size > 1000) persisted.delete(persisted.keys().next().value!);
  };

  /** Parses and validates, with the limits; the document, or the errors to send back. */
  const prepare = (query: string, variables: Record<string, unknown>, operationName?: string) => {
    let document: DocumentNode;
    try {
      document = parse(query, { maxTokens: 5000 });
    } catch (e) {
      return { errors: [e as GraphQLError] };
    }
    const errors = validate(schema, document, [...specifiedRules, limitsRule(variables, operationName)]);
    return errors.length > 0 ? { errors } : { document };
  };

  return {
    schema,
    prepare,
    async http(request: GraphQlRequest, authorization?: string): Promise<GraphQlHttpResult> {
      const persistedQuery = request.extensions?.persistedQuery;
      let query = request.query;
      if (persistedQuery) {
        const hash = persistedQuery.sha256Hash;
        if (persistedQuery.version !== 1 || !hash || !/^[0-9a-f]{64}$/.test(hash))
          return failure(400, 'persistedQuery needs version 1 and a SHA-256 hash in hex', 'BAD_USER_INPUT');
        if (query) {
          if (sha256(query) !== hash)
            return failure(400, 'the query does not match its SHA-256 hash', 'PERSISTED_QUERY_HASH_MISMATCH');
          remember(hash, query);
        } else {
          query = persisted.get(hash);
          // 200, as the Apollo protocol has it: the client then sends the query with its hash.
          if (!query) return failure(200, 'PersistedQueryNotFound', 'PERSISTED_QUERY_NOT_FOUND');
        }
      }
      if (!query) return failure(400, 'a query is required', 'BAD_USER_INPUT');
      const variables = request.variables ?? {};
      const operationName = request.operationName ?? undefined;
      const prepared = prepare(query, variables, operationName);
      if (prepared.errors) return { status: 400, body: { errors: prepared.errors.map((e) => e.toJSON()) } };
      const operation = getOperationAST(prepared.document!, operationName);
      if (operation?.operation === 'subscription')
        return failure(400, 'subscriptions are served over WebSocket at /graphql', 'BAD_USER_INPUT');
      const result = await execute({
        schema,
        document: prepared.document!,
        variableValues: variables,
        operationName,
        contextValue: { authorization, deps } satisfies Context,
      });
      return {
        status: 200,
        body: {
          ...(result.data !== undefined ? { data: result.data } : {}),
          ...(result.errors ? { errors: result.errors.map((e) => e.toJSON()) } : {}),
        },
      };
    },
    /** For graphql-ws: the context of one subscription, from the connection's init payload. */
    context: (authorization?: string): Context => ({ authorization, deps }),
    subscribe,
    execute,
  };
}
