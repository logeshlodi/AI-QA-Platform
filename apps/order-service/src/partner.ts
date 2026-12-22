import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/**
 * Credentials for partners: systems, not people, that read and update stock. Each of the three kinds
 * a partner integration meets in practice has its own endpoint, so the token matrix (part 2) can test
 * each one on its own:
 *
 * - API keys (GET /partner/stock/{sku}): in the X-API-Key header, the api_key query parameter or the
 *   api_key cookie; two keys valid at once while a partner rotates, a retired key refused with its
 *   date, and a request quota per key.
 * - Signed requests (PUT /partner/stock/{sku}): an HMAC-SHA256 signature over the method, path,
 *   chosen headers and a hash of the body, built the way AWS Signature Version 4 is (a canonical
 *   request, a string to sign, a key derived per day). A timestamp and a nonce stop a replay.
 * - Client certificates (GET /partner/mtls/stock/{sku}): mutual TLS ends at the edge (Caddy), which
 *   refuses any certificate not from the partner CA during the handshake and tells the service the
 *   subject and fingerprint in headers, with a secret only the edge holds. The service decides which
 *   certificate names may read stock.
 * - HTTP Digest (GET /partner/legacy/stock/{sku}, RFC 7616): for an older system that can send a user
 *   name and password but must not send the password itself. The service stores HA1, not the password. SHA-256 only; the nonce is the server's,
 *   signed and dated, so a stale or forged one is told apart.
 *
 * Everything here is pure (the clock and the random source are passed in), so the unit tests can
 * reach every branch; main.ts wires it to the routes. The stores (nonces, counters) live in this
 * process: with several replicas a gateway or a shared store would hold them instead.
 */

// ---------------------------------------------------------------------------------------------------
// Configuration, from the environment (JSON), checked with zod like every other input.

const apiKey = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,32}$/),
  key: z.string().min(16),
  /** After this instant the key is refused, with the date in the answer (the end of a rotation). */
  notAfter: z.iso.datetime({ offset: true }).optional(),
  /** Requests a window for this key; partners on different plans get different quotas. */
  limit: z.number().int().min(1).default(60),
  windowSeconds: z.number().int().min(1).default(60),
});
const signingKey = z.object({ id: z.string().regex(/^[a-z0-9-]{1,32}$/), secret: z.string().min(16) });
/**
 * A Digest user is stored as HA1, SHA-256 of `user:realm:password` in hex, the way Apache's htdigest
 * file stores it: the service can check an answer without ever holding the password.
 */
const digestUser = z.object({
  user: z.string().regex(/^[a-z0-9-]{1,32}$/),
  ha1: z.string().regex(/^[0-9a-f]{64}$/),
});

export type ApiKey = z.output<typeof apiKey>;
export type SigningKey = z.output<typeof signingKey>;
export type DigestUser = z.output<typeof digestUser>;

export interface PartnerConfig {
  apiKeys: ApiKey[];
  signingKeys: SigningKey[];
  digestUsers: DigestUser[];
  /** Signs the Digest nonces; several replicas need the same one to accept each other's nonces. */
  digestSecret: string;
  /** The TLS edge's secret: client-certificate headers count only when it comes with them. */
  edgeSecret?: string;
  /** Certificate common names (CN) allowed to read stock over mTLS. */
  mtlsClients: string[];
}

function list<T extends z.ZodType>(raw: string | undefined, item: T, name: string): z.output<T>[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${name} is not JSON`);
  }
  const checked = z.array(item).safeParse(parsed);
  if (!checked.success) throw new Error(`${name}: ${checked.error.issues.map((i) => i.message).join('; ')}`);
  return checked.data;
}

/** Off (no keys, no users) when the variables are unset: every partner request is then refused. */
export function partnerConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PartnerConfig {
  return {
    apiKeys: list(env.PARTNER_API_KEYS, apiKey, 'PARTNER_API_KEYS'),
    signingKeys: list(env.PARTNER_SIGNING_KEYS, signingKey, 'PARTNER_SIGNING_KEYS'),
    digestUsers: list(env.PARTNER_DIGEST_USERS, digestUser, 'PARTNER_DIGEST_USERS'),
    digestSecret: env.PARTNER_DIGEST_SECRET || randomBytes(32).toString('hex'),
    ...(env.EDGE_SHARED_SECRET ? { edgeSecret: env.EDGE_SHARED_SECRET } : {}),
    mtlsClients: (env.PARTNER_MTLS_CLIENTS ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  };
}

/** A refusal: the status, the message the body carries, and the challenge header when there is one. */
export interface Refusal {
  ok: false;
  status: 400 | 401 | 403 | 429;
  error: string;
  headers: Record<string, string>;
}

const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest();
const hex = (bytes: Buffer) => bytes.toString('hex');
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();

/**
 * Compares in constant time: both values are padded to the same length, so neither the length nor the
 * first differing byte shows in how long the comparison takes.
 */
function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  const length = Math.max(left.length, right.length, 1);
  const paddedLeft = Buffer.alloc(length);
  const paddedRight = Buffer.alloc(length);
  left.copy(paddedLeft);
  right.copy(paddedRight);
  return timingSafeEqual(paddedLeft, paddedRight) && left.length === right.length;
}

// ---------------------------------------------------------------------------------------------------
// API keys

export const API_KEY_CHALLENGE = 'ApiKey realm="partner", header="X-API-Key"';

export interface ApiKeyPlaces {
  header?: string | string[] | undefined;
  query?: string | null | undefined;
  cookie?: string | string[] | undefined;
}

/** The api_key value from a Cookie header, if there is one. */
export function apiKeyCookie(cookieHeader: string | string[] | undefined): string | undefined {
  const header = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  for (const part of (header ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === 'api_key') return decodeURIComponent(value.join('='));
  }
  return undefined;
}

/** A fixed window per key id: the same rule as the x-client-id quota, kept apart so plans can differ. */
export class KeyQuotas {
  private readonly windows = new Map<string, { startedAt: number; used: number }>();

  take(key: ApiKey, now: number): { allowed: boolean; remaining: number; resetSeconds: number } {
    const windowMs = key.windowSeconds * 1000;
    let window = this.windows.get(key.id);
    if (!window || now - window.startedAt >= windowMs) {
      window = { startedAt: now, used: 0 };
      this.windows.set(key.id, window);
    }
    const resetSeconds = Math.max(1, Math.ceil((window.startedAt + windowMs - now) / 1000));
    if (window.used >= key.limit) return { allowed: false, remaining: 0, resetSeconds };
    window.used += 1;
    return { allowed: true, remaining: key.limit - window.used, resetSeconds };
  }
}

export type ApiKeyResult = { ok: true; key: ApiKey; headers: Record<string, string> } | Refusal;

const keyRefusal = (error: string): Refusal => ({
  ok: false,
  status: 401,
  error,
  headers: { 'www-authenticate': API_KEY_CHALLENGE },
});

/**
 * Finds the key in its one place, checks it, then counts it. A key in two places is refused even when
 * both are the same: a client that sends it twice is usually adding the query copy by mistake, and the
 * query string is the place a key leaks from (server logs, browser history, the Referer header).
 */
export function checkApiKey(
  config: PartnerConfig,
  quotas: KeyQuotas,
  places: ApiKeyPlaces,
  now: number,
): ApiKeyResult {
  const header = Array.isArray(places.header) ? places.header[0] : places.header;
  const sent = [header, places.query ?? undefined, apiKeyCookie(places.cookie)].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
  if (sent.length === 0)
    return keyRefusal('an API key is required: X-API-Key header, api_key query parameter or api_key cookie');
  if (sent.length > 1) return { ...keyRefusal('send the API key in one place only'), status: 400 };
  const key = config.apiKeys.find((candidate) => sameSecret(candidate.key, sent[0]!));
  if (!key) return keyRefusal('unknown API key');
  if (key.notAfter && Date.parse(key.notAfter) <= now)
    return keyRefusal(`this API key was retired on ${key.notAfter.slice(0, 10)}; use its replacement`);
  const quota = quotas.take(key, now);
  const headers = {
    'ratelimit-limit': String(key.limit),
    'ratelimit-remaining': String(quota.remaining),
    'ratelimit-reset': String(quota.resetSeconds),
  };
  if (!quota.allowed)
    return {
      ok: false,
      status: 429,
      error: `API key ${key.id} has used its ${key.limit} requests for this window`,
      headers: { ...headers, 'retry-after': String(quota.resetSeconds) },
    };
  return { ok: true, key, headers };
}

// ---------------------------------------------------------------------------------------------------
// Signed requests (AWS Signature Version 4's construction, under this service's own names)

export const SIGNATURE_ALGORITHM = 'AIQA-HMAC-SHA256';
export const SIGNATURE_SERVICE = 'partner';
export const SIGNATURE_TERMINATOR = 'aiqa_request';
/** How far a request's date may be from the server's clock, either way. */
export const MAX_CLOCK_SKEW_SECONDS = 300;
const REQUIRED_SIGNED_HEADERS = ['host', 'x-aiqa-date', 'x-aiqa-nonce'];

export interface SignableRequest {
  method: string;
  /** The path and query as sent, e.g. /partner/stock/LAMP-1?dryRun=true. */
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** `20261221T093000Z`, as x-aiqa-date carries it. */
export function signatureDate(at: Date): string {
  return at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

function parseSignatureDate(value: string): number | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) : undefined;
}

function headerValue(headers: SignableRequest['headers'], name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value.join(',') : value;
}

/** The canonical request: what both sides hash, so any change to a signed part breaks the signature. */
export function canonicalRequest(request: SignableRequest, signedHeaders: string[]): string {
  const [path = '/', query = ''] = request.url.split('?');
  const canonicalQuery = new URLSearchParams(query);
  canonicalQuery.sort();
  const headers = signedHeaders
    .map((name) => `${name}:${(headerValue(request.headers, name) ?? '').trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  return [
    request.method.toUpperCase(),
    path,
    canonicalQuery.toString(),
    headers,
    signedHeaders.join(';'),
    hex(sha256(request.body)),
  ].join('\n');
}

/** The per-day key: HMAC chained over the date, the service and the terminator, as SigV4 does. */
export function signingKeyFor(secret: string, day: string): Buffer {
  const date = hmac(`AIQA${secret}`, day);
  return hmac(hmac(date, SIGNATURE_SERVICE), SIGNATURE_TERMINATOR);
}

export function signatureOf(secret: string, request: SignableRequest, signedHeaders: string[]): string {
  const date = headerValue(request.headers, 'x-aiqa-date') ?? '';
  const day = date.slice(0, 8);
  const scope = `${day}/${SIGNATURE_SERVICE}/${SIGNATURE_TERMINATOR}`;
  const stringToSign = [
    SIGNATURE_ALGORITHM,
    date,
    scope,
    hex(sha256(canonicalRequest(request, signedHeaders))),
  ].join('\n');
  return hex(hmac(signingKeyFor(secret, day), stringToSign));
}

/** Nonces seen within the allowed skew; older ones are dropped, as their dates are refused anyway. */
export class NonceStore {
  private readonly seen = new Map<string, number>();

  /** False when the nonce was already used; otherwise remembers it. */
  use(nonce: string, now: number): boolean {
    for (const [value, at] of this.seen)
      if (now - at > 2 * MAX_CLOCK_SKEW_SECONDS * 1000) this.seen.delete(value);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, now);
    return true;
  }
}

export type SignatureResult = { ok: true; keyId: string } | Refusal;

const signatureRefusal = (error: string): Refusal => ({
  ok: false,
  status: 401,
  error,
  headers: { 'www-authenticate': `${SIGNATURE_ALGORITHM} realm="partner"` },
});

const AUTHORIZATION =
  /^AIQA-HMAC-SHA256 Credential=([a-z0-9-]{1,32})\/(\d{8})\/partner\/aiqa_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/;

/**
 * Checks a signed request. The signature is checked before the nonce is recorded, so a stranger
 * cannot use up a partner's nonces by sending them with a bad signature.
 */
export function checkSignature(
  config: PartnerConfig,
  nonces: NonceStore,
  request: SignableRequest,
  now: number,
): SignatureResult {
  const authorization = headerValue(request.headers, 'authorization');
  if (!authorization?.startsWith(`${SIGNATURE_ALGORITHM} `))
    return signatureRefusal(`a signed request is required (${SIGNATURE_ALGORITHM})`);
  const parts = AUTHORIZATION.exec(authorization);
  if (!parts)
    return signatureRefusal(`the Authorization header is not a valid ${SIGNATURE_ALGORITHM} signature`);
  const [, keyId, day, signedList, signature] = parts as unknown as [string, string, string, string, string];
  const signedHeaders = signedList.split(';');
  if (!REQUIRED_SIGNED_HEADERS.every((name) => signedHeaders.includes(name)))
    return signatureRefusal('SignedHeaders must include host, x-aiqa-date and x-aiqa-nonce');
  const date = headerValue(request.headers, 'x-aiqa-date') ?? '';
  const sentAt = parseSignatureDate(date);
  if (sentAt === undefined) return signatureRefusal('x-aiqa-date must look like 20261221T093000Z');
  if (date.slice(0, 8) !== day)
    return signatureRefusal('the credential scope date does not match x-aiqa-date');
  if (Math.abs(now - sentAt) > MAX_CLOCK_SKEW_SECONDS * 1000)
    return signatureRefusal(
      `x-aiqa-date is more than ${MAX_CLOCK_SKEW_SECONDS} seconds from the server's clock`,
    );
  const nonce = headerValue(request.headers, 'x-aiqa-nonce') ?? '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce))
    return signatureRefusal('x-aiqa-nonce must be 16 to 64 letters, digits, - or _');
  const key = config.signingKeys.find((candidate) => candidate.id === keyId);
  if (!key) return signatureRefusal('unknown signing key');
  const expected = signatureOf(key.secret, request, signedHeaders);
  if (!timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex')))
    return signatureRefusal('the signature does not match');
  if (!nonces.use(`${keyId}:${nonce}`, now)) return signatureRefusal('this nonce was already used');
  return { ok: true, keyId };
}

// ---------------------------------------------------------------------------------------------------
// HTTP Digest (RFC 7616), SHA-256, qop=auth

export const DIGEST_REALM = 'aiqa-partner';
/** How long a nonce is fresh; after that the client is told stale=true and retries with a new one. */
export const DIGEST_NONCE_SECONDS = 300;

/** A nonce the server can check without storing it: when it was made, and an HMAC over that. */
export function digestNonce(secret: string, now: number, unique = randomBytes(12).toString('hex')): string {
  // When it was made, random bytes, and an HMAC over both. The random part keeps two challenges in
  // the same second apart: with the time alone they shared a nonce, and so one nonce count, so the
  // second client's nc=00000001 was taken for a replay.
  const issued = String(Math.floor(now / 1000));
  return `${issued}.${unique}.${hex(hmac(secret, `nonce:${issued}.${unique}`)).slice(0, 32)}`;
}

export function digestChallenge(secret: string, now: number, stale = false): string {
  return (
    `Digest realm="${DIGEST_REALM}", qop="auth", algorithm=SHA-256, ` +
    `nonce="${digestNonce(secret, now)}", opaque="${hex(sha256(DIGEST_REALM)).slice(0, 32)}"` +
    (stale ? ', stale=true' : '')
  );
}

/** The parameters RFC 7616 defines for an Authorization: Digest header; any other name is ignored. */
const DIGEST_PARAMS = new Set([
  'username',
  'realm',
  'nonce',
  'uri',
  'response',
  'algorithm',
  'cnonce',
  'opaque',
  'qop',
  'nc',
  'userhash',
  'stale',
]);
/** Longer than any real Digest header: refused before it is parsed. */
const MAX_DIGEST_HEADER = 2048;

/** The Authorization: Digest parameters, unquoted. Only the names RFC 7616 defines are kept. */
export function parseDigest(header: string | undefined): Map<string, string> | undefined {
  if (!header || header.length > MAX_DIGEST_HEADER || !/^Digest\s/i.test(header)) return undefined;
  const params = new Map<string, string>();
  const pattern = /([a-z]{1,16})=(?:"((?:[^"\\]|\\.){0,512})"|([^,\s]{0,512}))/gi;
  for (const m of header.slice(7).matchAll(pattern)) {
    const name = m[1]!.toLowerCase();
    if (DIGEST_PARAMS.has(name)) params.set(name, (m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1'));
  }
  return params;
}

/** response = H(HA1:nonce:nc:cnonce:qop:H(method:uri)), H being SHA-256 in hex (RFC 7616 §3.4.1). */
export function digestResponse(p: {
  ha1: string;
  method: string;
  uri: string;
  nonce: string;
  nc: string;
  cnonce: string;
}): string {
  const h = (text: string) => hex(sha256(text));
  return h(`${p.ha1}:${p.nonce}:${p.nc}:${p.cnonce}:auth:${h(`${p.method}:${p.uri}`)}`);
}

/** The highest nonce count used per nonce: a count that does not go up is a replay. */
export class NonceCounts {
  private readonly counts = new Map<string, { nc: number; at: number }>();

  advance(nonce: string, nc: number, now: number): boolean {
    for (const [value, entry] of this.counts)
      if (now - entry.at > 2 * DIGEST_NONCE_SECONDS * 1000) this.counts.delete(value);
    const last = this.counts.get(nonce);
    if (last && nc <= last.nc) return false;
    this.counts.set(nonce, { nc, at: now });
    return true;
  }
}

export type DigestResult = { ok: true; user: string } | Refusal;

export function checkDigest(
  config: PartnerConfig,
  counts: NonceCounts,
  request: { method: string; url: string; authorization: string | undefined },
  now: number,
): DigestResult {
  const challenge = (stale = false) => ({
    'www-authenticate': digestChallenge(config.digestSecret, now, stale),
  });
  const refuse = (error: string, stale = false): Refusal => ({
    ok: false,
    status: 401,
    error,
    headers: challenge(stale),
  });
  const params = parseDigest(request.authorization);
  if (!params) return refuse('digest credentials are required');
  const p = Object.fromEntries(params) as Partial<Record<string, string>>;
  for (const name of ['username', 'realm', 'nonce', 'uri', 'response', 'qop', 'nc', 'cnonce'])
    if (!p[name]) return refuse(`the digest credentials have no ${name}`);
  if (p.uri !== request.url) return { ...refuse('the digest uri does not match the request'), status: 400 };
  if (p.realm !== DIGEST_REALM) return refuse(`the realm must be ${DIGEST_REALM}`);
  if ((p.algorithm ?? 'MD5').toUpperCase() !== 'SHA-256') return refuse('only algorithm SHA-256 is accepted');
  if (p.qop !== 'auth') return refuse('qop must be auth');
  if (!/^[0-9a-f]{8}$/i.test(p.nc!)) return refuse('nc must be 8 hexadecimal digits');
  const [issued, unique, mac, ...extra] = p.nonce!.split('.');
  if (
    !issued ||
    !unique ||
    !mac ||
    extra.length > 0 ||
    !sameSecret(mac, hex(hmac(config.digestSecret, `nonce:${issued}.${unique}`)).slice(0, 32))
  )
    return refuse('the nonce was not issued by this server');
  // Checked before the response: a stale nonce with the right password is what a client retries.
  if (now / 1000 - Number(issued) > DIGEST_NONCE_SECONDS)
    return refuse('the nonce is stale; retry with the new one', true);
  const user = config.digestUsers.find((candidate) => candidate.user === p.username);
  const expected = digestResponse({
    // An unknown user is checked against an HA1 nobody has, so the answer and its time are the same
    // as for a wrong password: the refusal does not tell which user names exist.
    ha1: user?.ha1 ?? randomBytes(32).toString('hex'),
    method: request.method,
    uri: p.uri!,
    nonce: p.nonce!,
    nc: p.nc!,
    cnonce: p.cnonce!,
  });
  if (!user || !sameSecret(expected, p.response!.toLowerCase()))
    return refuse('the digest response does not match');
  if (!counts.advance(p.nonce!, Number.parseInt(p.nc!, 16), now))
    return refuse('the nonce count was already used');
  return { ok: true, user: user.user };
}

// ---------------------------------------------------------------------------------------------------
// Client certificates, verified by the TLS edge

export type ClientCertificateResult = { ok: true; client: string; fingerprint: string } | Refusal;

const certificateRefusal = (status: 401 | 403, error: string): Refusal => ({
  ok: false,
  status,
  error,
  headers: {},
});

/** The CN of a subject as Caddy writes it: `CN=partner-a,O=AIQA partners`. */
export function commonName(subject: string): string | undefined {
  for (const part of subject.split(/,(?=\s*[A-Za-z]+=)/)) {
    const [name, ...value] = part.trim().split('=');
    if (name?.toUpperCase() === 'CN') return value.join('=');
  }
  return undefined;
}

/**
 * The client certificate the edge verified for this request: its subject and SHA-256 fingerprint
 * (lower-case hex of the DER bytes). Undefined unless the request carries the edge's secret, so the
 * same headers sent to the order service directly count for nothing. Also used to check a token bound
 * to a certificate (RFC 8705, auth.ts).
 */
export function edgeCertificate(
  config: Pick<PartnerConfig, 'edgeSecret'>,
  headers: Record<string, string | string[] | undefined>,
): { subject: string; fingerprint: string } | undefined {
  const one = (name: string) => {
    const value = headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const secret = one('x-edge-secret');
  if (!config.edgeSecret || !secret || !sameSecret(secret, config.edgeSecret)) return undefined;
  const fingerprint = (one('x-client-cert-sha256') ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) return undefined;
  return { subject: one('x-client-cert-subject') ?? '', fingerprint };
}

/**
 * Who presented the client certificate, as the edge reports it. Without the edge's secret the
 * headers are anyone's words and count for nothing: the request did not come through mutual TLS.
 */
export function checkClientCertificate(
  config: PartnerConfig,
  headers: Record<string, string | string[] | undefined>,
): ClientCertificateResult {
  const presented = edgeCertificate(config, headers);
  const client = presented && commonName(presented.subject);
  if (!presented || !client)
    return certificateRefusal(401, 'a client certificate is required: use the mutual TLS address');
  const { fingerprint } = presented;
  if (!config.mtlsClients.includes(client))
    return certificateRefusal(403, `the certificate for ${client} may not read stock`);
  return { ok: true, client, fingerprint };
}
