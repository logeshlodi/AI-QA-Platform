// Partner credentials (src/partner.ts): every branch of the API key, signed request and Digest checks,
// with a fixed clock. The data suite (packages/data-framework/tests/partner/) runs the same rules
// against the running service.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  apiKeyCookie,
  canonicalRequest,
  checkApiKey,
  checkClientCertificate,
  checkDigest,
  commonName,
  checkSignature,
  digestNonce,
  digestResponse,
  KeyQuotas,
  NonceCounts,
  NonceStore,
  parseDigest,
  partnerConfigFromEnv,
  signatureDate,
  signatureOf,
  type PartnerConfig,
  type SignableRequest,
} from '../src/partner';

const NOW = Date.parse('2026-12-21T09:30:00Z');
/** HA1 for legacy-partner in the aiqa-partner realm, from the made-up phrase unit-test-phrase. */
const HA1 = createHash('sha256').update('legacy-partner:aiqa-partner:unit-test-phrase').digest('hex');
const OTHER_HA1 = createHash('sha256').update('legacy-partner:aiqa-partner:unit-test-other').digest('hex');
const config: PartnerConfig = {
  apiKeys: [
    { id: 'current', key: 'unit-test-key-current', limit: 60, windowSeconds: 60 },
    { id: 'previous', key: 'unit-test-key-previous', limit: 60, windowSeconds: 60 },
    {
      id: 'retired',
      key: 'unit-test-key-retired',
      notAfter: '2026-01-01T00:00:00Z',
      limit: 60,
      windowSeconds: 60,
    },
    { id: 'metered', key: 'unit-test-key-metered', limit: 2, windowSeconds: 10 },
  ],
  signingKeys: [{ id: 'partner-1', secret: 'unit-test-signing-secret' }],
  digestUsers: [{ user: 'legacy-partner', ha1: HA1 }],
  digestSecret: 'unit-test-digest-secret',
  edgeSecret: 'unit-test-edge-secret',
  mtlsClients: ['partner-a'],
};

describe('partner configuration', () => {
  it('reads the three lists from JSON, with defaults for each key quota', () => {
    const parsed = partnerConfigFromEnv({
      PARTNER_API_KEYS: '[{"id":"a","key":"unit-test-key-aaaa"}]',
      PARTNER_SIGNING_KEYS: '[{"id":"s","secret":"unit-test-secret-ssss"}]',
      PARTNER_DIGEST_USERS: `[{"user":"u","ha1":"${HA1}"}]`,
      PARTNER_DIGEST_SECRET: 'fixed',
    });
    expect(parsed.apiKeys).toEqual([{ id: 'a', key: 'unit-test-key-aaaa', limit: 60, windowSeconds: 60 }]);
    expect(parsed.signingKeys[0]?.id).toBe('s');
    expect(parsed.digestUsers[0]?.user).toBe('u');
    expect(parsed.digestSecret).toBe('fixed');
  });

  it('is empty when unset, and refuses JSON that is not a list of valid entries', () => {
    expect(partnerConfigFromEnv({}).apiKeys).toEqual([]);
    expect(() => partnerConfigFromEnv({ PARTNER_API_KEYS: '{' })).toThrow('PARTNER_API_KEYS is not JSON');
    expect(() => partnerConfigFromEnv({ PARTNER_API_KEYS: '[{"id":"a","key":"short"}]' })).toThrow(
      'PARTNER_API_KEYS',
    );
  });
});

describe('API keys', () => {
  const check = (places: Parameters<typeof checkApiKey>[2], quotas = new KeyQuotas(), now = NOW) =>
    checkApiKey(config, quotas, places, now);

  it('accepts a key in the header, the query or the cookie', () => {
    expect(check({ header: 'unit-test-key-current' })).toMatchObject({ ok: true, key: { id: 'current' } });
    expect(check({ query: 'unit-test-key-current' })).toMatchObject({ ok: true, key: { id: 'current' } });
    expect(check({ cookie: 'theme=dark; api_key=unit-test-key-current' })).toMatchObject({ ok: true });
  });

  it('asks for a key when there is none, with its challenge', () => {
    expect(check({})).toEqual({
      ok: false,
      status: 401,
      error: 'an API key is required: X-API-Key header, api_key query parameter or api_key cookie',
      headers: { 'www-authenticate': 'ApiKey realm="partner", header="X-API-Key"' },
    });
  });

  it('refuses a key sent in two places with 400, even the same key', () => {
    expect(check({ header: 'unit-test-key-current', query: 'unit-test-key-current' })).toMatchObject({
      status: 400,
      error: 'send the API key in one place only',
    });
  });

  it('refuses an unknown key, and a retired one with its date', () => {
    expect(check({ header: 'unit-test-key-unknown' })).toMatchObject({
      status: 401,
      error: 'unknown API key',
    });
    expect(check({ header: 'unit-test-key-retired' })).toMatchObject({
      status: 401,
      error: 'this API key was retired on 2026-01-01; use its replacement',
    });
  });

  it('accepts both keys while a partner rotates from one to the other', () => {
    expect(check({ header: 'unit-test-key-previous' })).toMatchObject({ ok: true, key: { id: 'previous' } });
    expect(check({ header: 'unit-test-key-current' })).toMatchObject({ ok: true, key: { id: 'current' } });
  });

  it('counts each key on its own, and answers 429 with Retry-After past its quota', () => {
    const quotas = new KeyQuotas();
    expect(check({ header: 'unit-test-key-metered' }, quotas)).toMatchObject({
      ok: true,
      headers: { 'ratelimit-limit': '2', 'ratelimit-remaining': '1', 'ratelimit-reset': '10' },
    });
    check({ header: 'unit-test-key-metered' }, quotas);
    expect(check({ header: 'unit-test-key-metered' }, quotas, NOW + 4_000)).toEqual({
      ok: false,
      status: 429,
      error: 'API key metered has used its 2 requests for this window',
      headers: {
        'ratelimit-limit': '2',
        'ratelimit-remaining': '0',
        'ratelimit-reset': '6',
        'retry-after': '6',
      },
    });
    expect(check({ header: 'unit-test-key-current' }, quotas)).toMatchObject({ ok: true });
    expect(check({ header: 'unit-test-key-metered' }, quotas, NOW + 10_000)).toMatchObject({ ok: true });
  });

  it('reads the api_key cookie among others, decoded', () => {
    expect(apiKeyCookie('a=1; api_key=x%3Dy; b=2')).toBe('x=y');
    expect(apiKeyCookie(undefined)).toBeUndefined();
  });
});

describe('signed requests', () => {
  const date = signatureDate(new Date(NOW));
  const signed = (
    overrides: Partial<{
      nonce: string;
      date: string;
      body: string;
      signedHeaders: string[];
      keyId: string;
      secret: string;
      url: string;
    }> = {},
  ): SignableRequest => {
    const o = {
      nonce: 'nonce-0123456789abcdef',
      date,
      body: '{"stock":7}',
      signedHeaders: ['content-type', 'host', 'x-aiqa-date', 'x-aiqa-nonce'],
      keyId: 'partner-1',
      secret: 'unit-test-signing-secret',
      url: '/partner/stock/LAMP-1',
      ...overrides,
    };
    const request: SignableRequest = {
      method: 'PUT',
      url: o.url,
      body: Buffer.from(o.body),
      headers: {
        host: 'order-service:8080',
        'content-type': 'application/json',
        'x-aiqa-date': o.date,
        'x-aiqa-nonce': o.nonce,
      },
    };
    const signature = signatureOf(o.secret, request, o.signedHeaders);
    request.headers.authorization =
      `AIQA-HMAC-SHA256 Credential=${o.keyId}/${o.date.slice(0, 8)}/partner/aiqa_request, ` +
      `SignedHeaders=${o.signedHeaders.join(';')}, Signature=${signature}`;
    return request;
  };
  const check = (request: SignableRequest, nonces = new NonceStore(), now = NOW) =>
    checkSignature(config, nonces, request, now);

  it('writes the date the way the header carries it', () => {
    expect(date).toBe('20261221T093000Z');
  });

  it('builds the canonical request from the method, path, sorted query, headers and body hash', () => {
    const request = signed({ url: '/partner/stock/LAMP-1?b=2&a=1' });
    expect(canonicalRequest(request, ['host', 'x-aiqa-date']).split('\n')).toEqual([
      'PUT',
      '/partner/stock/LAMP-1',
      'a=1&b=2',
      'host:order-service:8080',
      'x-aiqa-date:20261221T093000Z',
      '',
      'host;x-aiqa-date',
      createHash('sha256').update('{"stock":7}').digest('hex'),
    ]);
  });

  it('accepts a request signed with the partner key', () => {
    expect(check(signed())).toEqual({ ok: true, keyId: 'partner-1' });
  });

  it('refuses a request that is not signed, or not in the expected form', () => {
    const plain = signed();
    plain.headers.authorization = 'Bearer abc';
    expect(check(plain)).toMatchObject({
      status: 401,
      error: 'a signed request is required (AIQA-HMAC-SHA256)',
    });
    plain.headers.authorization = 'AIQA-HMAC-SHA256 Signature=abc';
    expect(check(plain)).toMatchObject({
      error: 'the Authorization header is not a valid AIQA-HMAC-SHA256 signature',
    });
  });

  it('refuses a body changed after signing', () => {
    const request = signed();
    request.body = Buffer.from('{"stock":9000}');
    expect(check(request)).toMatchObject({ status: 401, error: 'the signature does not match' });
  });

  it('refuses a request signed with another secret, or under a key id nobody has', () => {
    expect(check(signed({ secret: 'unit-test-other-secret' }))).toMatchObject({
      error: 'the signature does not match',
    });
    expect(check(signed({ keyId: 'partner-9' }))).toMatchObject({ error: 'unknown signing key' });
  });

  it('refuses a signature that leaves the date, nonce or host unsigned', () => {
    expect(check(signed({ signedHeaders: ['host', 'x-aiqa-date'] }))).toMatchObject({
      error: 'SignedHeaders must include host, x-aiqa-date and x-aiqa-nonce',
    });
  });

  it('refuses a request more than 300 seconds old or ahead', () => {
    expect(check(signed(), new NonceStore(), NOW + 301_000)).toMatchObject({
      error: "x-aiqa-date is more than 300 seconds from the server's clock",
    });
    expect(check(signed(), new NonceStore(), NOW - 301_000)).toMatchObject({
      error: "x-aiqa-date is more than 300 seconds from the server's clock",
    });
    expect(check(signed(), new NonceStore(), NOW + 299_000)).toMatchObject({ ok: true });
  });

  it('refuses a date that is not in the expected form, or a scope for another day', () => {
    expect(check(signed({ date: '2026-12-21T09:30:00Z' }))).toMatchObject({ status: 401 });
    const request = signed();
    request.headers.authorization = (request.headers.authorization as string).replace(
      '/20261221/',
      '/20261220/',
    );
    expect(check(request)).toMatchObject({ error: 'the credential scope date does not match x-aiqa-date' });
  });

  it('refuses the same nonce twice, and keeps a bad signature from using one up', () => {
    const nonces = new NonceStore();
    const forged = signed({ secret: 'unit-test-other-secret' });
    expect(check(forged, nonces)).toMatchObject({ error: 'the signature does not match' });
    expect(check(signed(), nonces)).toMatchObject({ ok: true });
    expect(check(signed(), nonces)).toMatchObject({ status: 401, error: 'this nonce was already used' });
  });

  it('refuses a nonce that is too short to be unique', () => {
    expect(check(signed({ nonce: 'short' }))).toMatchObject({
      error: 'x-aiqa-nonce must be 16 to 64 letters, digits, - or _',
    });
  });
});

describe('HTTP Digest', () => {
  const uri = '/partner/legacy/stock/LAMP-1';
  const authorization = (
    o: Partial<{
      user: string;
      ha1: string;
      nonce: string;
      nc: string;
      uri: string;
      algorithm: string;
      qop: string;
      realm: string;
    }> = {},
  ) => {
    const p = {
      user: 'legacy-partner',
      ha1: HA1,
      nonce: digestNonce(config.digestSecret, NOW),
      nc: '00000001',
      uri,
      algorithm: 'SHA-256',
      qop: 'auth',
      realm: 'aiqa-partner',
      ...o,
    };
    const response = digestResponse({ ...p, method: 'GET', cnonce: 'c0ffee' });
    return (
      `Digest username="${p.user}", realm="${p.realm}", nonce="${p.nonce}", uri="${p.uri}", ` +
      `algorithm=${p.algorithm}, qop=${p.qop}, nc=${p.nc}, cnonce="c0ffee", response="${response}"`
    );
  };
  const check = (header: string | undefined, counts = new NonceCounts(), now = NOW) =>
    checkDigest(config, counts, { method: 'GET', url: uri, authorization: header }, now);

  it('challenges a request with no credentials: SHA-256, qop=auth, a nonce of its own', () => {
    const refused = check(undefined);
    expect(refused).toMatchObject({ ok: false, status: 401, error: 'digest credentials are required' });
    const challenge = Object.fromEntries(
      parseDigest((refused as { headers: Record<string, string> }).headers['www-authenticate'])!,
    );
    expect(challenge).toMatchObject({ realm: 'aiqa-partner', qop: 'auth', algorithm: 'SHA-256' });
    expect(challenge.nonce).toMatch(/^\d+\.[0-9a-f]{24}\.[0-9a-f]{32}$/);
  });

  it('accepts the right answer, proven without the password crossing the wire', () => {
    expect(check(authorization())).toEqual({ ok: true, user: 'legacy-partner' });
  });

  it('answers a wrong password and an unknown user the same way', () => {
    expect(check(authorization({ ha1: OTHER_HA1 }))).toMatchObject({
      status: 401,
      error: 'the digest response does not match',
    });
    expect(check(authorization({ user: 'nobody' }))).toMatchObject({
      status: 401,
      error: 'the digest response does not match',
    });
  });

  it('refuses MD5 and other qop values', () => {
    expect(check(authorization({ algorithm: 'MD5' }))).toMatchObject({
      error: 'only algorithm SHA-256 is accepted',
    });
    expect(check(authorization({ qop: 'auth-int' }))).toMatchObject({ error: 'qop must be auth' });
  });

  it('refuses credentials made for another URI with 400', () => {
    expect(check(authorization({ uri: '/partner/legacy/stock/OTHER' }))).toMatchObject({
      status: 400,
      error: 'the digest uri does not match the request',
    });
  });

  it('refuses a nonce it never issued, and marks an old one stale so the client retries', () => {
    expect(
      check(authorization({ nonce: `${NOW / 1000}.${'a'.repeat(24)}.${'0'.repeat(32)}` })),
    ).toMatchObject({
      error: 'the nonce was not issued by this server',
    });
    const stale = check(authorization(), new NonceCounts(), NOW + 301_000);
    expect(stale).toMatchObject({ status: 401, error: 'the nonce is stale; retry with the new one' });
    expect((stale as { headers: Record<string, string> }).headers['www-authenticate']).toContain(
      'stale=true',
    );
  });

  it('refuses a nonce count that does not go up: a replayed request', () => {
    const counts = new NonceCounts();
    const nonce = digestNonce(config.digestSecret, NOW);
    expect(check(authorization({ nonce, nc: '00000001' }), counts)).toMatchObject({ ok: true });
    expect(check(authorization({ nonce, nc: '00000002' }), counts)).toMatchObject({ ok: true });
    expect(check(authorization({ nonce, nc: '00000002' }), counts)).toMatchObject({
      error: 'the nonce count was already used',
    });
  });

  it('gives two challenges in the same second different nonces, each with its own count', () => {
    const first = digestNonce(config.digestSecret, NOW);
    const second = digestNonce(config.digestSecret, NOW);
    expect(first).not.toBe(second);
    const counts = new NonceCounts();
    expect(check(authorization({ nonce: first }), counts)).toMatchObject({ ok: true });
    expect(check(authorization({ nonce: second }), counts)).toMatchObject({ ok: true });
  });

  it('reads quoted and bare parameters, with escapes', () => {
    expect(parseDigest('Digest username="a\\"b", nc=00000001, qop=auth')).toEqual(
      new Map([
        ['username', 'a"b'],
        ['nc', '00000001'],
        ['qop', 'auth'],
      ]),
    );
  });

  it('keeps only the parameters RFC 7616 defines, and refuses an oversized header', () => {
    expect(parseDigest('Digest __proto__="x", constructor=y, nc=00000001')).toEqual(
      new Map([['nc', '00000001']]),
    );
    expect(parseDigest(`Digest username="${'-'.repeat(3000)}"`)).toBeUndefined();
    expect(parseDigest('Basic abc')).toBeUndefined();
  });
});

describe('client certificates, verified at the edge', () => {
  const FINGERPRINT = 'bad0f84dbee747fa260ea16ffebf273ebb57dc8ca1fb994879081b18a0bf2aaf';
  const fromEdge = (subject: string, secret = 'unit-test-edge-secret') => ({
    'x-edge-secret': secret,
    'x-client-cert-subject': subject,
    'x-client-cert-sha256': FINGERPRINT,
  });

  it('reads the common name from the subject as the edge writes it', () => {
    expect(commonName('CN=partner-a,O=AIQA partners')).toBe('partner-a');
    expect(commonName('O=AIQA partners,CN=partner-b')).toBe('partner-b');
    expect(commonName('O=AIQA partners')).toBeUndefined();
  });

  it('accepts a listed certificate name that comes through the edge', () => {
    expect(checkClientCertificate(config, fromEdge('CN=partner-a,O=AIQA partners'))).toEqual({
      ok: true,
      client: 'partner-a',
      fingerprint: FINGERPRINT,
    });
  });

  it('answers 403 for a certificate from the partner CA whose name is not listed', () => {
    expect(checkClientCertificate(config, fromEdge('CN=partner-b,O=AIQA partners'))).toMatchObject({
      status: 403,
      error: 'the certificate for partner-b may not read stock',
    });
  });

  it('ignores certificate headers that come without the edge secret, or with the wrong one', () => {
    const refusal = { status: 401, error: 'a client certificate is required: use the mutual TLS address' };
    expect(checkClientCertificate(config, fromEdge('CN=partner-a', 'unit-test-guess'))).toMatchObject(
      refusal,
    );
    const noSecret: Record<string, string | undefined> = fromEdge('CN=partner-a');
    delete noSecret['x-edge-secret'];
    expect(checkClientCertificate(config, noSecret)).toMatchObject(refusal);
    expect(
      checkClientCertificate({ ...config, edgeSecret: undefined }, fromEdge('CN=partner-a')),
    ).toMatchObject(refusal);
  });

  it('reads the edge secret, and the allowed names, from the environment', () => {
    const parsed = partnerConfigFromEnv({
      EDGE_SHARED_SECRET: 'unit-test-edge',
      PARTNER_MTLS_CLIENTS: 'a, b',
    });
    expect(parsed.edgeSecret).toBe('unit-test-edge');
    expect(parsed.mtlsClients).toEqual(['a', 'b']);
  });
});
