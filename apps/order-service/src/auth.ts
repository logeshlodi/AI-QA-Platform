// Who may call the order service: verifies Keycloak access tokens (roles, audience, issuer) and
// DPoP proofs that bind a token to the client key that asked for it (RFC 9449).
import { createHash } from 'node:crypto';
import {
  calculateJwkThumbprint,
  createRemoteJWKSet,
  decodeProtectedHeader,
  EmbeddedJWK,
  errors,
  jwtVerify,
  type JWK,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

/**
 * Bearer-token checks for the endpoints that change data (RFC 6750). Tokens are JWTs from Keycloak,
 * checked against its published signing keys: signature, expiry, issuer, audience and the required
 * realm role. Off when AUTH_ISSUER is unset; on in the Docker stack and in the Kubernetes chart (keycloak.enabled).
 */
export interface AuthConfig {
  /** The `iss` every token must carry, e.g. http://localhost:8180/realms/aiqa. */
  issuer: string;
  /** The `aud` every token must carry: this service's name. */
  audience: string;
  /** Where the signing keys are fetched from; inside Docker this is not the issuer's host. */
  jwksUrl: string;
}

export function authConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AuthConfig | undefined {
  const issuer = env.AUTH_ISSUER;
  if (!issuer) return undefined;
  return {
    issuer,
    audience: env.AUTH_AUDIENCE ?? 'order-service',
    jwksUrl: env.AUTH_JWKS_URL ?? `${issuer}/protocol/openid-connect/certs`,
  };
}

export type AuthResult =
  | { ok: true; subject: string | undefined }
  | {
      ok: false;
      status: 401 | 403;
      error: 'invalid_token' | 'insufficient_scope' | 'invalid_dpop_proof' | undefined;
      description: string;
      /** The challenge's scheme: DPoP for a refused DPoP proof (RFC 9449 section 7.1), else Bearer. */
      scheme?: 'DPoP';
    };

/**
 * The request a DPoP proof is checked against (RFC 9449): its method and URL, and the DPoP header.
 * Without it (the GraphQL route), a DPoP-bound token is refused.
 */
export interface DpopRequest {
  method: string;
  /** The URL the client called, without query or fragment: what the proof's htu must name. */
  url: string;
  proof: string | undefined;
  /**
   * The SHA-256 fingerprint (hex) of the client certificate the TLS edge verified for this request,
   * when it came through mutual TLS. A certificate-bound token (RFC 8705) needs it.
   */
  certificateSha256?: string;
}

export type Authorizer = (
  authorization: string | undefined,
  role: string,
  request?: DpopRequest,
) => Promise<AuthResult>;

/** The algorithms a DPoP proof may be signed with: asymmetric only (RFC 9449 section 4.3). */
export const DPOP_ALGORITHMS = ['ES256', 'ES384', 'RS256', 'PS256', 'EdDSA'];
/** How far a proof's iat may be from the server's clock, either way. */
export const DPOP_MAX_AGE_SECONDS = 60;

/** The proofs' ids seen within the allowed age: a proof is good for one request. */
export class DpopReplayCache {
  private readonly seen = new Map<string, number>();

  use(jti: string, now: number): boolean {
    for (const [id, at] of this.seen) if (now - at > 2 * DPOP_MAX_AGE_SECONDS * 1000) this.seen.delete(id);
    if (this.seen.has(jti)) return false;
    this.seen.set(jti, now);
    return true;
  }
}

const invalidProof = (description: string): AuthResult => ({
  ok: false,
  status: 401,
  error: 'invalid_dpop_proof',
  description,
  scheme: 'DPoP',
});

/** The URL a proof's htu is compared with: scheme and host in lower case, no query, no fragment. */
export function normalisedHtu(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    // Scheme and host are case-insensitive; the path is not.
    return `${parsed.protocol}//${parsed.host}`.toLowerCase() + parsed.pathname;
  } catch {
    return undefined;
  }
}

/**
 * Checks a DPoP proof for one request and one token (RFC 9449 section 4.3): a JWT of type dpop+jwt,
 * signed with the public key in its own header, naming this method and URL, issued just now, never
 * seen before, carrying the hash of this access token, from the key the token is bound to.
 */
export async function checkDpopProof(
  request: DpopRequest,
  token: string,
  boundThumbprint: string,
  replays: DpopReplayCache,
  now = Date.now(),
): Promise<AuthResult | undefined> {
  if (!request.proof) return invalidProof('a DPoP proof is required with a DPoP-bound token');
  let header;
  try {
    header = decodeProtectedHeader(request.proof);
  } catch {
    return invalidProof('the DPoP proof is not a JWT');
  }
  const jwk = header.jwk as JWK | undefined;
  if (!jwk || 'd' in jwk) return invalidProof('the DPoP proof must carry a public key in its header');
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(request.proof, EmbeddedJWK, {
      typ: 'dpop+jwt',
      algorithms: DPOP_ALGORITHMS,
      requiredClaims: ['jti', 'htm', 'htu', 'iat'],
      currentDate: new Date(now),
      // iat is checked below, both ways; jose would refuse only a future one.
      clockTolerance: DPOP_MAX_AGE_SECONDS,
    }));
  } catch (error) {
    if (error instanceof errors.JOSEAlgNotAllowed)
      return invalidProof('the DPoP proof algorithm is not accepted');
    if (error instanceof errors.JWTClaimValidationFailed && error.claim === 'typ')
      return invalidProof('the DPoP proof must have typ dpop+jwt');
    if (error instanceof errors.JWSSignatureVerificationFailed)
      return invalidProof('the DPoP proof signature is invalid');
    return invalidProof('the DPoP proof is not valid');
  }
  if (payload.htm !== request.method)
    return invalidProof(`the DPoP proof is for ${String(payload.htm)}, not ${request.method}`);
  if (typeof payload.htu !== 'string' || normalisedHtu(payload.htu) !== normalisedHtu(request.url))
    return invalidProof('the DPoP proof is for another URL');
  if (Math.abs(now / 1000 - (payload.iat ?? 0)) > DPOP_MAX_AGE_SECONDS)
    return invalidProof(`the DPoP proof was not made within ${DPOP_MAX_AGE_SECONDS} seconds`);
  const ath = createHash('sha256').update(token).digest('base64url');
  if (payload.ath !== ath) return invalidProof('the DPoP proof is for another access token');
  if ((await calculateJwkThumbprint(jwk, 'sha256')) !== boundThumbprint)
    return invalidProof('the DPoP proof is signed with another key than the token is bound to');
  if (!replays.use(String(payload.jti), now)) return invalidProof('the DPoP proof was already used');
  return undefined;
}

const unauthorized = (description: string): AuthResult => ({
  ok: false,
  status: 401,
  error: 'invalid_token',
  description,
});

/** No credentials at all: a bare challenge, no error code (RFC 6750 section 3.1). */
const noCredentials: AuthResult = {
  ok: false,
  status: 401,
  error: undefined,
  description: 'a bearer token is required',
};

/** Keycloak puts realm roles in realm_access.roles. */
const rolesOf = (payload: JWTPayload): string[] => {
  const access = payload.realm_access as { roles?: unknown } | undefined;
  return Array.isArray(access?.roles) ? access.roles.filter((r): r is string => typeof r === 'string') : [];
};

/** `keys` is injectable so unit tests can sign their own tokens; production fetches and caches the JWKS. */
export function createAuthorizer(
  config: AuthConfig,
  keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(config.jwksUrl)),
  replays = new DpopReplayCache(),
): Authorizer {
  return async (authorization, role, request) => {
    if (!authorization) return noCredentials;
    // The scheme name is case-insensitive (RFC 9110 section 11.1): "bearer" is as good as "Bearer".
    // DPoP (RFC 9449) is the scheme for a token bound to the client's key.
    const match = /^(Bearer|DPoP) ([A-Za-z0-9._~+/-]+=*)$/i.exec(authorization);
    if (!match) return unauthorized('the Authorization header must be "Bearer <token>"');
    const dpopScheme = match[1]!.toLowerCase() === 'dpop';
    const token = match[2]!;

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        issuer: config.issuer,
        audience: config.audience,
        // Only the algorithm Keycloak signs with: never "none", never a symmetric one an attacker can forge.
        algorithms: ['RS256'],
        // jose accepts a token with no exp at all; one that never expires is never acceptable here.
        requiredClaims: ['exp'],
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) return unauthorized('the token has expired');
      if (error instanceof errors.JWTClaimValidationFailed)
        return unauthorized(`the token's ${error.claim} is not accepted`);
      if (error instanceof errors.JWSSignatureVerificationFailed)
        return unauthorized('the token signature is invalid');
      if (error instanceof errors.JWKSNoMatchingKey)
        return unauthorized('the token was not signed by a trusted key');
      if (error instanceof errors.JOSEAlgNotAllowed)
        return unauthorized('the token algorithm is not accepted');
      return unauthorized('the token is not valid');
    }

    // Keycloak marks what a token is for in typ. An ID token says who signed in, and a refresh token is
    // for Keycloak alone; only an access token ("Bearer") may call an API.
    // Keycloak types a DPoP-bound access token "DPoP".
    if (payload.typ !== undefined && payload.typ !== 'Bearer' && payload.typ !== 'DPoP')
      return unauthorized(`a ${String(payload.typ)} token is not an access token`);

    // A token bound to a key (cnf.jkt) is worth nothing without a proof from that key: sent as a
    // plain bearer token it is refused, so a stolen copy cannot be used. A DPoP request needs one.
    const jkt = (payload.cnf as { jkt?: unknown } | undefined)?.jkt;
    if (typeof jkt === 'string') {
      if (!dpopScheme)
        return unauthorized('a DPoP-bound token must be sent with the DPoP scheme and a proof');
      if (!request) return unauthorized('a DPoP-bound token is not accepted here');
      const refused = await checkDpopProof(request, token, jkt, replays);
      if (refused) return refused;
    } else if (dpopScheme) return unauthorized('the DPoP scheme needs a DPoP-bound token');

    // A token bound to a client certificate (cnf["x5t#S256"], RFC 8705 section 3) is accepted only
    // over mutual TLS with that certificate: a copy sent without it, or with another, is refused.
    const x5t = (payload.cnf as { 'x5t#S256'?: unknown } | undefined)?.['x5t#S256'];
    if (typeof x5t === 'string') {
      if (!request?.certificateSha256)
        return unauthorized(
          'a certificate-bound token must be sent with its client certificate (mutual TLS)',
        );
      if (certificateThumbprint(request.certificateSha256) !== x5t)
        return unauthorized('the token is bound to another client certificate');
    }
    if (!rolesOf(payload).includes(role)) {
      return {
        ok: false,
        status: 403,
        error: 'insufficient_scope',
        description: `the ${role} role is required`,
      };
    }
    return { ok: true, subject: payload.sub };
  };
}

/** A certificate's x5t#S256 (RFC 8705 section 3.1): its SHA-256, base64url, from the hex the edge sends. */
export function certificateThumbprint(sha256Hex: string): string {
  return Buffer.from(sha256Hex, 'hex').toString('base64url');
}

/** The WWW-Authenticate header for a refusal (RFC 6750 section 3). */
export function challenge(result: Extract<AuthResult, { ok: false }>): string {
  // A refused DPoP proof is answered in the DPoP scheme, with the algorithms a proof may use.
  const parts =
    result.scheme === 'DPoP'
      ? ['DPoP realm="order-service"', `algs="${DPOP_ALGORITHMS.join(' ')}"`]
      : ['Bearer realm="order-service"'];
  if (result.error) parts.push(`error="${result.error}"`, `error_description="${result.description}"`);
  return parts.join(', ');
}
