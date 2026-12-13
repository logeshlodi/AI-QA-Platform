import { stack } from './stack';
import { clientSecret } from './token-manager';

/**
 * Service clients of the local test realm (infrastructure/docker/keycloak/aiqa-realm.json). Their
 * secrets are fixed, published, dev-only values: that realm exists only inside the throwaway stack.
 * Another realm's secrets come from AIQA_CLIENT_SECRET_<CLIENT> (token-manager.ts clientSecret).
 */
export const CLIENTS = {
  /** Has catalog-admin, audience order-service: the allowed case. */
  catalogAdmin: 'catalog-admin-cli',
  /** Like catalogAdmin, and Keycloak also gives it a refresh token (client_credentials.use_refresh_token). */
  refreshing: 'catalog-admin-refreshing',
  /** A valid token without catalog-admin: 403. */
  storefront: 'storefront',
  /** Has catalog-admin, but its tokens expire after 2 seconds. */
  shortLived: 'catalog-admin-short-lived',
  /** Has catalog-admin, but its tokens are for another API (audience other-api). */
  otherApi: 'other-api-client',
} as const;

export type ClientId = (typeof CLIENTS)[keyof typeof CLIENTS];

/** What Keycloak's token endpoint answers; refresh_token only for a client set up to get one. */
export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  token_type: string;
}

/** Every token Keycloak hands one of the realm's service clients for a grant (default: client credentials). */
export async function clientTokens(
  clientId: ClientId,
  grant: Record<string, string> = { grant_type: 'client_credentials' },
  tokenUrl = stack.tokenUrl,
): Promise<TokenSet> {
  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...grant,
      client_id: clientId,
      client_secret: clientSecret(clientId),
    }),
  });
  if (!response.ok)
    throw new Error(`Keycloak refused a token for ${clientId}: ${response.status} ${await response.text()}`);
  return (await response.json()) as TokenSet;
}

/** An access token for one of the realm's service clients (OAuth 2.0 client credentials grant). */
export async function clientToken(clientId: ClientId, tokenUrl = stack.tokenUrl): Promise<string> {
  return (await clientTokens(clientId, undefined, tokenUrl)).access_token;
}

/** The token's claims, unverified: for tests that need to read or tamper with them. */
export function claimsOf(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}
