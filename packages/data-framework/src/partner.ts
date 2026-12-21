/**
 * A partner's side of the order service's partner credentials (apps/order-service/src/partner.ts):
 * the API keys, signing key and Digest user the stack is started with, and the client half of the
 * signature and Digest schemes. Written here from the specifications (SigV4's construction, RFC 7616),
 * not imported from the service, so the specs check the service against an independent client rather
 * than against its own code.
 *
 * The values are the stack's dev-only credentials (infrastructure/docker/stack.compose.yml and the
 * Kubernetes chart): published on purpose, valid nowhere else.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { stack } from './stack';

export const PARTNER = {
  keys: {
    current: process.env.PARTNER_KEY_CURRENT ?? 'dev-only-partner-key-current',
    previous: process.env.PARTNER_KEY_PREVIOUS ?? 'dev-only-partner-key-previous',
    retired: process.env.PARTNER_KEY_RETIRED ?? 'dev-only-partner-key-retired',
    /** Three requests per ten seconds, for the quota spec. */
    metered: process.env.PARTNER_KEY_METERED ?? 'dev-only-partner-key-metered',
  },
  signing: {
    id: 'partner-1',
    secret: process.env.PARTNER_SIGNING_SECRET ?? 'dev-only-partner-signing-secret',
  },
  digest: {
    user: 'legacy-partner',
    /**
     * HA1, SHA-256 of `legacy-partner:aiqa-partner:dev-only-legacy-password`: what a Digest client
     * derives from the password once, and all it needs to answer a challenge.
     */
    ha1: process.env.PARTNER_DIGEST_HA1 ?? 'a9b5cbca5aa8ac20d2b197ad485f466784378f26e64719772c0a823f7081c79b',
  },
} as const;

const sha256Hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

/** A fresh nonce: 24 random bytes, base64url, 32 characters. */
export const newNonce = () => randomBytes(24).toString('base64url');

/** `20261221T093000Z` for an instant. */
export const signatureDate = (at: Date) =>
  at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

export interface SignOptions {
  method: string;
  /** Path and query, as they will be sent. */
  path: string;
  body: string;
  keyId?: string;
  secret?: string;
  at?: Date;
  nonce?: string;
  /** The headers to sign; host, x-aiqa-date and x-aiqa-nonce are required by the service. */
  signedHeaders?: string[];
}

/**
 * The headers of a signed request: canonical request → string to sign → signature with the day's
 * derived key, as AWS Signature Version 4 builds it, under the service's names.
 */
export function signedHeaders(o: SignOptions): Record<string, string> {
  const date = signatureDate(o.at ?? new Date());
  const day = date.slice(0, 8);
  const headers: Record<string, string> = {
    host: new URL(stack.serviceUrl).host,
    'content-type': 'application/json',
    'x-aiqa-date': date,
    'x-aiqa-nonce': o.nonce ?? newNonce(),
  };
  const names = o.signedHeaders ?? ['content-type', 'host', 'x-aiqa-date', 'x-aiqa-nonce'];
  const [path = '/', query = ''] = o.path.split('?');
  const sortedQuery = new URLSearchParams(query);
  sortedQuery.sort();
  const canonical = [
    o.method,
    path,
    sortedQuery.toString(),
    names.map((name) => `${name}:${headers[name] ?? ''}\n`).join(''),
    names.join(';'),
    sha256Hex(o.body),
  ].join('\n');
  const scope = `${day}/partner/aiqa_request`;
  const toSign = ['AIQA-HMAC-SHA256', date, scope, sha256Hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(`AIQA${o.secret ?? PARTNER.signing.secret}`, day), 'partner'), 'aiqa_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  // Host is signed but not sent from here: Playwright sets it from the URL, to the same value.
  return {
    'content-type': headers['content-type']!,
    'x-aiqa-date': headers['x-aiqa-date']!,
    'x-aiqa-nonce': headers['x-aiqa-nonce']!,
    authorization:
      `AIQA-HMAC-SHA256 Credential=${o.keyId ?? PARTNER.signing.id}/${scope}, ` +
      `SignedHeaders=${names.join(';')}, Signature=${signature}`,
  };
}

/** The parameters of a `WWW-Authenticate: Digest ...` challenge. */
export function digestChallenge(header: string | undefined): Record<string, string> {
  // No prototype: a parameter named like one of Object's own properties is just a parameter.
  const params = Object.create(null) as Record<string, string>;
  for (const m of (header ?? '')
    .replace(/^Digest\s+/i, '')
    .matchAll(/([a-z]{1,16})=(?:"([^"]{0,512})"|([^,\s]{0,512}))/gi))
    params[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? '';
  return params;
}

export interface DigestOptions {
  challenge: Record<string, string>;
  method: string;
  uri: string;
  user?: string;
  /** HA1 for the user (hex); a random one stands for a client that does not know the password. */
  ha1?: string;
  nc?: number;
  algorithm?: string;
}

/** An HA1 nobody's password produces: for the wrong-password and unknown-user cases. */
export const unknownHa1 = () => randomBytes(32).toString('hex');

/** An `Authorization: Digest ...` answer to a challenge (RFC 7616, SHA-256, qop=auth). */
export function digestAuthorization(o: DigestOptions): string {
  const user = o.user ?? PARTNER.digest.user;
  const realm = o.challenge.realm ?? '';
  const nonce = o.challenge.nonce ?? '';
  const nc = (o.nc ?? 1).toString(16).padStart(8, '0');
  const cnonce = randomBytes(8).toString('hex');
  const ha2 = sha256Hex(`${o.method}:${o.uri}`);
  const response = sha256Hex(`${o.ha1 ?? PARTNER.digest.ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`);
  return (
    `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${o.uri}", ` +
    `algorithm=${o.algorithm ?? 'SHA-256'}, qop=auth, nc=${nc}, cnonce="${cnonce}", ` +
    `opaque="${o.challenge.opaque ?? ''}", response="${response}"`
  );
}
