// Unit tests for the order service's token checks (auth.ts): roles, audience, expiry and DPoP
// proofs, against keys made in the test.
import { createHash } from 'node:crypto';
import {
  calculateJwkThumbprint,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWK,
} from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  authConfigFromEnv,
  certificateThumbprint,
  challenge,
  createAuthorizer,
  normalisedHtu,
  type Authorizer,
} from '../src/auth';

// Every way a bearer token can be wrong, checked without Keycloak: the test signs its own tokens with
// a key pair it generates, and gives the authorizer that key set in place of the remote JWKS. The
// stack's auth spec does the same against a real Keycloak.

const ISSUER = 'http://localhost:8180/realms/aiqa';
const config = { issuer: ISSUER, audience: 'order-service', jwksUrl: 'unused' };
const ROLE = 'catalog-admin';

let trusted: { privateKey: CryptoKey; jwk: JWK };
let attacker: { privateKey: CryptoKey };
let authorize: Authorizer;

async function token(
  claims: Record<string, unknown> = {},
  {
    key = trusted.privateKey,
    kid = 'trusted',
    expiresIn = '5m',
  }: { key?: CryptoKey; kid?: string; expiresIn?: string } = {},
): Promise<string> {
  // Defaults first, so a test can override any claim (an issuer, an audience) by passing it.
  return new SignJWT({
    iss: ISSUER,
    aud: 'order-service',
    sub: 'service-account-catalog-admin-cli',
    realm_access: { roles: [ROLE] },
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  trusted = {
    privateKey: pair.privateKey,
    jwk: { ...(await exportJWK(pair.publicKey)), kid: 'trusted', alg: 'RS256', use: 'sig' },
  };
  attacker = { privateKey: (await generateKeyPair('RS256')).privateKey };
  authorize = createAuthorizer(config, createLocalJWKSet({ keys: [trusted.jwk] }));
});

describe('bearer-token checks', () => {
  it('lets a valid token with the role through', async () => {
    expect(await authorize(`Bearer ${await token()}`, ROLE)).toEqual({
      ok: true,
      subject: 'service-account-catalog-admin-cli',
    });
  });

  it('asks for a token when there is none, without an error code', async () => {
    const result = await authorize(undefined, ROLE);
    expect(result).toMatchObject({ ok: false, status: 401, error: undefined });
    if (!result.ok) expect(challenge(result)).toBe('Bearer realm="order-service"');
  });

  it('refuses a header that is not "Bearer <token>"', async () => {
    expect(await authorize(`Basic ${Buffer.from('admin:admin').toString('base64')}`, ROLE)).toMatchObject({
      status: 401,
      error: 'invalid_token',
    });
    expect(await authorize('Bearer not a token', ROLE)).toMatchObject({
      status: 401,
      error: 'invalid_token',
    });
  });

  it('answers 403, not 401, for a valid token without the role', async () => {
    const result = await authorize(`Bearer ${await token({ realm_access: { roles: ['shopper'] } })}`, ROLE);
    expect(result).toMatchObject({ ok: false, status: 403, error: 'insufficient_scope' });
    if (!result.ok) expect(challenge(result)).toContain('error="insufficient_scope"');
  });

  it('refuses an expired token', async () => {
    const expired = await token({}, { expiresIn: '-1s' });
    expect(await authorize(`Bearer ${expired}`, ROLE)).toMatchObject({
      status: 401,
      description: 'the token has expired',
    });
  });

  it('refuses a token for another audience or from another issuer', async () => {
    const otherApi = await new SignJWT({ realm_access: { roles: [ROLE] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'trusted' })
      .setIssuer(ISSUER)
      .setAudience('other-api')
      .setExpirationTime('5m')
      .sign(trusted.privateKey);
    expect(await authorize(`Bearer ${otherApi}`, ROLE)).toMatchObject({
      status: 401,
      description: "the token's aud is not accepted",
    });
    const otherIssuer = await token({ iss: 'http://evil.example/realms/aiqa' });
    expect(await authorize(`Bearer ${otherIssuer}`, ROLE)).toMatchObject({
      status: 401,
      description: "the token's iss is not accepted",
    });
  });

  it('refuses a token whose claims were changed after signing', async () => {
    const [header, , signature] = (await token({ realm_access: { roles: ['shopper'] } })).split('.');
    const forged = `${header}.${b64({ iss: ISSUER, aud: 'order-service', exp: Math.floor(Date.now() / 1000) + 300, realm_access: { roles: [ROLE] } })}.${signature}`;
    expect(await authorize(`Bearer ${forged}`, ROLE)).toMatchObject({
      status: 401,
      description: 'the token signature is invalid',
    });
  });

  it('refuses a token signed with somebody else’s key', async () => {
    const ownKey = await token({}, { key: attacker.privateKey, kid: 'trusted' });
    expect(await authorize(`Bearer ${ownKey}`, ROLE)).toMatchObject({ status: 401, error: 'invalid_token' });
    const unknownKid = await token({}, { key: attacker.privateKey, kid: 'attacker' });
    expect(await authorize(`Bearer ${unknownKid}`, ROLE)).toMatchObject({
      status: 401,
      error: 'invalid_token',
    });
  });

  it('refuses an unsigned token (alg "none")', async () => {
    const payload = {
      iss: ISSUER,
      aud: 'order-service',
      exp: Math.floor(Date.now() / 1000) + 300,
      realm_access: { roles: [ROLE] },
    };
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.`;
    expect(await authorize(`Bearer ${unsigned}`, ROLE)).toMatchObject({
      status: 401,
      error: 'invalid_token',
    });
  });

  it('refuses an HS256 token keyed with the public key (algorithm confusion)', async () => {
    const publicKeyAsSecret = new TextEncoder().encode(JSON.stringify(trusted.jwk));
    const confused = await new SignJWT({ realm_access: { roles: [ROLE] } })
      .setProtectedHeader({ alg: 'HS256', kid: 'trusted' })
      .setIssuer(ISSUER)
      .setAudience('order-service')
      .setExpirationTime('5m')
      .sign(publicKeyAsSecret);
    expect(await authorize(`Bearer ${confused}`, ROLE)).toMatchObject({
      status: 401,
      error: 'invalid_token',
    });
  });
});

describe('auth configuration', () => {
  it('accepts the scheme name in any case, as HTTP says it is case-insensitive', async () => {
    expect(await authorize(`bearer ${await token()}`, ROLE)).toMatchObject({ ok: true });
    expect(await authorize(`BEARER ${await token()}`, ROLE)).toMatchObject({ ok: true });
  });

  it('takes an access token, and refuses an ID token or a refresh token from the same issuer', async () => {
    expect(await authorize(`Bearer ${await token({ typ: 'Bearer' })}`, ROLE)).toMatchObject({ ok: true });
    for (const typ of ['ID', 'Refresh', 'Offline'])
      expect(await authorize(`Bearer ${await token({ typ })}`, ROLE)).toEqual({
        ok: false,
        status: 401,
        error: 'invalid_token',
        description: `a ${typ} token is not an access token`,
      });
  });

  it('refuses a token that never expires, or is not valid yet', async () => {
    const forever = await new SignJWT({ iss: ISSUER, aud: 'order-service', realm_access: { roles: [ROLE] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'trusted' })
      .setIssuedAt()
      .sign(trusted.privateKey);
    expect(await authorize(`Bearer ${forever}`, ROLE)).toMatchObject({
      status: 401,
      description: "the token's exp is not accepted",
    });
    const later = Math.floor(Date.now() / 1000) + 3600;
    expect(await authorize(`Bearer ${await token({ nbf: later })}`, ROLE)).toMatchObject({
      status: 401,
      description: "the token's nbf is not accepted",
    });
  });

  it('refuses an opaque token (not a JWT), as a reference token would need introspection', async () => {
    expect(await authorize('Bearer 2YotnFZFEjr1zCsicMWpAA', ROLE)).toMatchObject({
      status: 401,
      description: 'the token is not valid',
    });
  });

  it('is off without AUTH_ISSUER, and derives the JWKS URL from the issuer', () => {
    expect(authConfigFromEnv({})).toBeUndefined();
    expect(authConfigFromEnv({ AUTH_ISSUER: ISSUER })).toEqual({
      issuer: ISSUER,
      audience: 'order-service',
      jwksUrl: `${ISSUER}/protocol/openid-connect/certs`,
    });
  });
});

describe('DPoP-bound tokens (RFC 9449)', () => {
  const URL_CALLED = 'http://order-service:8080/products/LAMP-1';
  let client: { privateKey: CryptoKey; jwk: JWK };
  let thumbprint: string;

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256');
    client = { privateKey: pair.privateKey, jwk: await exportJWK(pair.publicKey) };
    thumbprint = await calculateJwkThumbprint(client.jwk, 'sha256');
  });

  /** A DPoP-bound access token, as Keycloak issues one: typ DPoP and cnf.jkt. */
  const boundToken = (jkt = thumbprint) => token({ typ: 'DPoP', cnf: { jkt } });

  async function proof(
    accessToken: string,
    o: Partial<{
      htm: string;
      htu: string;
      iat: number;
      jti: string;
      typ: string;
      key: CryptoKey;
      jwk: JWK;
      ath: string;
    }> = {},
  ): Promise<string> {
    return new SignJWT({
      htm: o.htm ?? 'PUT',
      htu: o.htu ?? URL_CALLED,
      jti: o.jti ?? crypto.randomUUID(),
      ath: o.ath ?? createHash('sha256').update(accessToken).digest('base64url'),
    })
      .setProtectedHeader({ alg: 'ES256', typ: o.typ ?? 'dpop+jwt', jwk: o.jwk ?? client.jwk })
      .setIssuedAt(o.iat ?? Math.floor(Date.now() / 1000))
      .sign(o.key ?? client.privateKey);
  }

  const call = async (accessToken: string, dpop: string | undefined, scheme = 'DPoP') =>
    authorize(`${scheme} ${accessToken}`, ROLE, { method: 'PUT', url: URL_CALLED, proof: dpop });

  it('lets a bound token through with a fresh proof from its key', async () => {
    const t = await boundToken();
    expect(await call(t, await proof(t))).toEqual({ ok: true, subject: 'service-account-catalog-admin-cli' });
  });

  it('refuses a bound token sent as a plain bearer token: a stolen copy is worth nothing', async () => {
    const t = await boundToken();
    expect(await call(t, await proof(t), 'Bearer')).toMatchObject({
      status: 401,
      error: 'invalid_token',
      description: 'a DPoP-bound token must be sent with the DPoP scheme and a proof',
    });
  });

  it('refuses the DPoP scheme for a token that is not bound', async () => {
    const t = await token();
    expect(await call(t, await proof(t))).toMatchObject({
      description: 'the DPoP scheme needs a DPoP-bound token',
    });
  });

  it('answers a missing or wrong proof in the DPoP scheme, with invalid_dpop_proof', async () => {
    const t = await boundToken();
    const refused = await call(t, undefined);
    expect(refused).toMatchObject({
      status: 401,
      error: 'invalid_dpop_proof',
      description: 'a DPoP proof is required with a DPoP-bound token',
    });
    expect(challenge(refused as Extract<typeof refused, { ok: false }>)).toBe(
      'DPoP realm="order-service", algs="ES256 ES384 RS256 PS256 EdDSA", error="invalid_dpop_proof", ' +
        'error_description="a DPoP proof is required with a DPoP-bound token"',
    );
  });

  it.each([
    ['another method', { htm: 'DELETE' }, 'the DPoP proof is for DELETE, not PUT'],
    ['another URL', { htu: 'http://order-service:8080/products/OTHER' }, 'the DPoP proof is for another URL'],
    [
      'an old proof',
      { iat: Math.floor(Date.now() / 1000) - 120 },
      'the DPoP proof was not made within 60 seconds',
    ],
    ['another access token', { ath: 'x'.repeat(43) }, 'the DPoP proof is for another access token'],
    ['the wrong type', { typ: 'JWT' }, 'the DPoP proof must have typ dpop+jwt'],
  ])('refuses a proof for %s', async (_name, change, description) => {
    const t = await boundToken();
    expect(await call(t, await proof(t, change))).toMatchObject({ error: 'invalid_dpop_proof', description });
  });

  it('refuses a proof from another key than the token is bound to', async () => {
    const other = await generateKeyPair('ES256');
    const t = await boundToken();
    const fromOtherKey = await proof(t, { key: other.privateKey, jwk: await exportJWK(other.publicKey) });
    expect(await call(t, fromOtherKey)).toMatchObject({
      description: 'the DPoP proof is signed with another key than the token is bound to',
    });
  });

  it('refuses a proof whose signature does not match the key in its header', async () => {
    const other = await generateKeyPair('ES256');
    const t = await boundToken();
    expect(await call(t, await proof(t, { key: other.privateKey }))).toMatchObject({
      description: 'the DPoP proof signature is invalid',
    });
  });

  it('refuses the same proof twice: a replay', async () => {
    const t = await boundToken();
    const once = await proof(t);
    expect(await call(t, once)).toMatchObject({ ok: true });
    expect(await call(t, once)).toMatchObject({ description: 'the DPoP proof was already used' });
  });

  it('refuses a bound token where no proof can be checked (the GraphQL route)', async () => {
    const t = await boundToken();
    expect(await authorize(`DPoP ${t}`, ROLE)).toMatchObject({
      description: 'a DPoP-bound token is not accepted here',
    });
  });

  it('compares the URL with scheme and host in any case, and the path as written', () => {
    expect(normalisedHtu('HTTP://Order-Service:8080/products/LAMP-1?x=1#y')).toBe(
      'http://order-service:8080/products/LAMP-1',
    );
    expect(normalisedHtu('not a url')).toBeUndefined();
  });
});

describe('certificate-bound tokens (RFC 8705)', () => {
  // Fingerprints as the TLS edge sends them: SHA-256 of the certificate's DER bytes, hex.
  const PARTNER_A = createHash('sha256').update('partner-a certificate').digest('hex');
  const PARTNER_B = createHash('sha256').update('partner-b certificate').digest('hex');
  const request = (certificateSha256?: string) => ({
    method: 'PUT',
    url: 'http://edge:8444/products/LAMP-1',
    proof: undefined,
    ...(certificateSha256 ? { certificateSha256 } : {}),
  });
  const boundToken = () => token({ cnf: { 'x5t#S256': certificateThumbprint(PARTNER_A) } });

  it('turns the edge fingerprint into the x5t#S256 Keycloak puts in the token', () => {
    expect(certificateThumbprint(PARTNER_A)).toBe(Buffer.from(PARTNER_A, 'hex').toString('base64url'));
    expect(certificateThumbprint(PARTNER_A)).toMatch(/^[\w-]{43}$/);
  });

  it('lets a bound token through with the certificate it is bound to', async () => {
    expect(await authorize(`Bearer ${await boundToken()}`, ROLE, request(PARTNER_A))).toEqual({
      ok: true,
      subject: 'service-account-catalog-admin-cli',
    });
  });

  it('refuses a bound token without a client certificate: a stolen copy is worth nothing', async () => {
    const t = await boundToken();
    for (const r of [request(), undefined])
      expect(await authorize(`Bearer ${t}`, ROLE, r)).toMatchObject({
        status: 401,
        error: 'invalid_token',
        description: 'a certificate-bound token must be sent with its client certificate (mutual TLS)',
      });
  });

  it('refuses a bound token presented with another certificate', async () => {
    expect(await authorize(`Bearer ${await boundToken()}`, ROLE, request(PARTNER_B))).toMatchObject({
      status: 401,
      error: 'invalid_token',
      description: 'the token is bound to another client certificate',
    });
  });

  it('leaves an unbound token alone, with or without a certificate', async () => {
    const t = await token();
    expect(await authorize(`Bearer ${t}`, ROLE, request(PARTNER_B))).toMatchObject({ ok: true });
    expect(await authorize(`Bearer ${t}`, ROLE, request())).toMatchObject({ ok: true });
  });
});
