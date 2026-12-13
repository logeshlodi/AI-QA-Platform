/**
 * Access tokens for the test suites: one per Keycloak client (one per role), fetched once, kept, and
 * fetched again shortly before it expires, so a suite asks Keycloak once per role instead of once per
 * test. Client secrets come from the environment (the secret store in CI), falling back to the realm's
 * published dev-only values. Tokens and secrets never appear in what this module prints, throws or
 * serialises: `redactCredentials` scrubs any text that might carry one, and the manager prints as a
 * count, not its contents.
 */
import { inspect } from 'node:util';
import { z } from 'zod';
import type { ClientId } from './auth';
import { stack } from './stack';

const tokenAnswer = z.object({ access_token: z.string().min(1), token_type: z.string() });

/** The secret of one client: `AIQA_CLIENT_SECRET_<CLIENT_ID>` (upper case, `-` as `_`) when set. */
export function clientSecret(clientId: string, env: NodeJS.ProcessEnv = process.env): string {
  const name = `AIQA_CLIENT_SECRET_${clientId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  // The stack's realm publishes its dev-only secrets (infrastructure/docker/keycloak/aiqa-realm.json);
  // any other identity provider must be given them through the environment.
  return env[name] ?? `dev-only-${clientId}-secret`;
}

const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const BEARER = /\b(Bearer|Basic)\s+[\w~+/.=-]+/gi;
const SECRET_FIELD =
  /("?(?:client_secret|access_token|refresh_token|id_token|password)"?\s*[:=]\s*"?)[^"&\s,}]+/gi;

/**
 * Text with credentials replaced: JWTs, `Bearer`/`Basic` values, secret fields in JSON or form bodies,
 * and any extra values given (the client secrets in use, which have no recognisable shape).
 */
export function redactCredentials(text: string, extra: readonly string[] = []): string {
  let out = text;
  for (const value of extra) if (value.length >= 6) out = out.split(value).join('[redacted]');
  return out
    .replace(JWT, '[redacted-jwt]')
    .replace(BEARER, '$1 [redacted]')
    .replace(SECRET_FIELD, '$1[redacted]');
}

interface Cached {
  token: string;
  /** When to fetch the next one, in ms since the epoch. */
  refreshAt: number;
}

export interface TokenManagerOptions {
  tokenUrl?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  now?: () => number;
  /** Fetch a new token this long before the old one expires (at most half its lifetime). */
  refreshBeforeMs?: number;
}

export class TokenManager {
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, Promise<string>>();
  private readonly secretsUsed = new Set<string>();
  /** Tokens fetched from Keycloak, per client: a test checks it asked once, not once per call. */
  readonly fetched = new Map<string, number>();

  constructor(private readonly options: TokenManagerOptions = {}) {}

  /** The client's current access token: the cached one, or a new one when it is close to expiry. */
  async token(clientId: ClientId): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    const cached = this.cache.get(clientId);
    if (cached && now < cached.refreshAt) return cached.token;
    // Tests running at the same moment share one request instead of each fetching its own.
    let pending = this.inFlight.get(clientId);
    if (!pending) {
      pending = this.fetchToken(clientId).finally(() => this.inFlight.delete(clientId));
      this.inFlight.set(clientId, pending);
    }
    return pending;
  }

  /** `{ authorization: 'Bearer …' }` for the client, for extraHTTPHeaders or one request. */
  async headers(clientId: ClientId): Promise<{ authorization: string }> {
    return { authorization: `Bearer ${await this.token(clientId)}` };
  }

  /** Drops the cached token, e.g. after the service refused it. */
  forget(clientId: ClientId): void {
    this.cache.delete(clientId);
  }

  /** `redactCredentials` that also knows the client secrets this manager used. */
  redact(text: string): string {
    return redactCredentials(text, [...this.secretsUsed]);
  }

  private async fetchToken(clientId: ClientId): Promise<string> {
    const secret = clientSecret(clientId, this.options.env);
    this.secretsUsed.add(secret);
    const doFetch = this.options.fetch ?? fetch;
    const response = await doFetch(this.options.tokenUrl ?? stack.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: secret,
      }),
    });
    const text = await response.text();
    if (!response.ok)
      // The answer is cut and scrubbed: an identity provider may echo the request, secret included.
      throw new Error(
        `TokenManager.token(${clientId}) → ${response.status}: ${this.redact(text.slice(0, 200))}`,
      );
    // JSON.parse and zod both quote what they could not read; neither message goes out as it is.
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`TokenManager.token(${clientId}) → ${response.status}: the answer is not JSON`);
    }
    const answer = tokenAnswer.safeParse(parsed);
    if (!answer.success)
      throw new Error(`TokenManager.token(${clientId}) → ${response.status}: the answer has no access_token`);
    const token = answer.data.access_token;
    this.fetched.set(clientId, (this.fetched.get(clientId) ?? 0) + 1);
    this.cache.set(clientId, { token, refreshAt: this.refreshTime(token) });
    return token;
  }

  private refreshTime(token: string): number {
    const now = (this.options.now ?? Date.now)();
    const claims = z
      .object({ exp: z.number(), iat: z.number().optional() })
      .safeParse(JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8') || '{}'));
    // A token we cannot read the expiry of is used once, never cached.
    if (!claims.success) return now;
    const expiresAt = claims.data.exp * 1000;
    const lifetime = expiresAt - (claims.data.iat ? claims.data.iat * 1000 : now);
    const before = Math.min(this.options.refreshBeforeMs ?? 30_000, lifetime / 2);
    return expiresAt - before;
  }

  // Printed, logged or serialised, the manager shows how many tokens it holds, never the tokens.
  toJSON(): string {
    return `[TokenManager: ${this.cache.size} cached]`;
  }
  toString(): string {
    return this.toJSON();
  }
  [inspect.custom](): string {
    return this.toJSON();
  }
}
