import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { clientSecret, redactCredentials, TokenManager } from '../../src/token-manager';

// The token manager against a fake token endpoint and a fake clock: what it caches, when it fetches
// again, and that no token or secret leaks into what it prints or throws.

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (claims: object) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}.c2lnbmF0dXJl`;

function setup(lifetimeS = 300) {
  let now = 1_800_000_000_000;
  const requests: URLSearchParams[] = [];
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    requests.push(new URLSearchParams(String(init.body)));
    const iat = Math.floor(now / 1000);
    const token = jwt({ iat, exp: iat + lifetimeS, n: requests.length });
    return new Response(JSON.stringify({ access_token: token, token_type: 'Bearer' }), { status: 200 });
  }) as typeof fetch;
  const manager = new TokenManager({
    fetch: fakeFetch,
    now: () => now,
    tokenUrl: 'http://idp/token',
    env: {},
  });
  return { manager, requests, advance: (ms: number) => (now += ms) };
}

describe('TokenManager', () => {
  it('fetches one token per client and hands the same one out until it is close to expiry', async () => {
    const { manager, requests } = setup();
    const first = await manager.token('catalog-admin-cli');
    expect(await manager.token('catalog-admin-cli')).toBe(first);
    expect(await manager.token('storefront')).not.toBe(first);
    expect(requests.map((r) => r.get('client_id'))).toEqual(['catalog-admin-cli', 'storefront']);
  });

  it('fetches a new token 30 seconds before the old one expires, not after', async () => {
    const { manager, requests, advance } = setup(300);
    const first = await manager.token('catalog-admin-cli');
    advance(269_000);
    expect(await manager.token('catalog-admin-cli')).toBe(first);
    advance(1_000); // 30 s left
    expect(await manager.token('catalog-admin-cli')).not.toBe(first);
    expect(requests).toHaveLength(2);
  });

  it('refreshes a short-lived token at half its lifetime, so a 2-second token is never handed out stale', async () => {
    const { manager, requests, advance } = setup(2);
    const first = await manager.token('catalog-admin-short-lived');
    advance(999);
    expect(await manager.token('catalog-admin-short-lived')).toBe(first);
    advance(1);
    expect(await manager.token('catalog-admin-short-lived')).not.toBe(first);
    expect(requests).toHaveLength(2);
  });

  it('shares one request between callers asking at the same moment', async () => {
    const { manager, requests } = setup();
    const tokens = await Promise.all(Array.from({ length: 5 }, () => manager.token('storefront')));
    expect(new Set(tokens).size).toBe(1);
    expect(requests).toHaveLength(1);
  });

  it('reads the client secret from the environment when it is set', () => {
    expect(clientSecret('catalog-admin-cli', { AIQA_CLIENT_SECRET_CATALOG_ADMIN_CLI: 'from-vault' })).toBe(
      'from-vault',
    );
    expect(clientSecret('catalog-admin-cli', {})).toBe('dev-only-catalog-admin-cli-secret');
  });
});

describe('TokenManager never shows a credential', () => {
  it('prints, logs and serialises as a count, not the tokens it holds', async () => {
    const { manager } = setup();
    const token = await manager.token('catalog-admin-cli');
    for (const shown of [String(manager), JSON.stringify({ manager }), inspect(manager), `${manager}`])
      expect(shown).not.toContain(token);
    expect(inspect(manager)).toBe('[TokenManager: 1 cached]');
  });

  it('scrubs a refusal that echoes the request: no secret, no token in the error', async () => {
    const secret = 'S3cret-from-the-vault';
    const leaked = jwt({ sub: 'x' });
    const echoing = (async (_url: string, init: RequestInit) =>
      new Response(`bad request: ${String(init.body)} (previous token ${leaked})`, {
        status: 400,
      })) as typeof fetch;
    const manager = new TokenManager({
      fetch: echoing,
      tokenUrl: 'http://idp/token',
      env: { AIQA_CLIENT_SECRET_STOREFRONT: secret },
    });
    const error = await manager.token('storefront').then(
      () => undefined,
      (e: unknown) => e as Error,
    );
    expect(error?.message).toMatch(/^TokenManager\.token\(storefront\) → 400: bad request/);
    expect(error?.message).not.toContain(secret);
    expect(error?.message).not.toContain(leaked);
  });

  it('does not quote an answer it cannot parse', async () => {
    const answer = (async () => new Response('not json eyJabc.eyJdef.ghi', { status: 200 })) as typeof fetch;
    const manager = new TokenManager({ fetch: answer, tokenUrl: 'http://idp/token', env: {} });
    await expect(manager.token('storefront')).rejects.toThrow(/the answer is not JSON$/);
  });

  it('redactCredentials removes JWTs, bearer and basic values, and secret fields', () => {
    const token = jwt({ sub: 'u' });
    const text = [
      `authorization: Bearer ${token}`,
      'Authorization: Basic dXNlcjpwYXNz',
      `{"access_token":"${token}","refresh_token":"r-123456"}`,
      'client_id=a&client_secret=topsecret&grant_type=client_credentials',
    ].join('\n');
    const out = redactCredentials(text);
    expect(out).not.toContain(token);
    expect(out).not.toMatch(/dXNlcjpwYXNz|r-123456|topsecret/);
    expect(out).toContain('client_id=a');
  });
});
