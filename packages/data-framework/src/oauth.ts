/**
 * OAuth 2.0 and OpenID Connect from the client's side, against the stack's Keycloak, without a
 * browser: what a command-line tool or a backend does. A person's sign-in goes through Keycloak's
 * own HTML forms with an APIRequestContext (its cookie jar is the "browser"), so the token matrix
 * specs can drive the authorization code and device flows at the API level.
 *
 * The loopback redirect (http://127.0.0.1:8765/callback) is never fetched: the flow stops at the
 * redirect that carries the code, as a native app's listener would receive it.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { z } from 'zod';
import { stack } from './stack';

/** The realm's base URL, from the token URL the suites already use (…/realms/aiqa/protocol/…). */
export const realmUrl = (): string => stack.tokenUrl.replace(/\/protocol\/openid-connect\/token$/, '');
export const oidcUrl = (endpoint: string): string => `${realmUrl()}/protocol/openid-connect/${endpoint}`;

/**
 * The issuer of every token. The stack fixes Keycloak's public address (KC_HOSTNAME,
 * http://localhost:8180), so the issuer is the same whichever address a suite reaches Keycloak at.
 */
export const issuer = (): string => process.env.AUTH_ISSUER ?? 'http://localhost:8180/realms/aiqa';

/**
 * Keycloak writes the links on its pages (form actions, redirects, verification URLs) with its
 * public address. A suite inside the Docker network reaches it as keycloak:8080, where localhost:8180
 * is nothing, so a link to the public address is followed at the address the suites use.
 */
export function onStack(url: URL): URL {
  const publicOrigin = new URL(issuer()).origin;
  const reached = new URL(realmUrl()).origin;
  if (url.origin !== publicOrigin || publicOrigin === reached) return url;
  return new URL(`${url.pathname}${url.search}${url.hash}`, reached);
}

/** The public client of a command-line tool, and its loopback redirect (infrastructure/docker/keycloak). */
export const CLI = { clientId: 'cli-pkce', redirectUri: 'http://127.0.0.1:8765/callback' } as const;

/** A person who may change the catalogue: the realm's published, dev-only test user. */
export const CATALOG_EDITOR = {
  username: 'qa-catalog-editor',
  password: process.env.AIQA_CATALOG_EDITOR_PASSWORD ?? 'dev-only-qa-catalog-editor-password',
  email: 'qa-catalog-editor@aiqa.test',
} as const;

const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** A PKCE verifier (43 characters, the shortest RFC 7636 allows) and its S256 challenge. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}

/** The OIDC at_hash of an access token: the left half of its SHA-256, base64url (RS256 tokens). */
export const atHash = (accessToken: string): string =>
  base64url(createHash('sha256').update(accessToken).digest().subarray(0, 16));

export const tokenResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.string(),
  expires_in: z.number(),
  refresh_token: z.string().optional(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
  issued_token_type: z.string().optional(),
});
export type TokenResponse = z.infer<typeof tokenResponse>;

export const oauthError = z.object({ error: z.string(), error_description: z.string().optional() });

/** The form a Keycloak page asks the person to fill in: where it posts, and its hidden fields. */
function formOf(html: string): { action: string; hidden: Record<string, string> } | undefined {
  const form = /<form\b[^>]*\baction="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (!form) return undefined;
  const hidden: Record<string, string> = {};
  for (const input of form[2]!.matchAll(/<input\b[^>]*>/gi)) {
    const name = /\bname="([^"]+)"/.exec(input[0])?.[1];
    const type = /\btype="([^"]+)"/.exec(input[0])?.[1];
    if (name && type === 'hidden') hidden[name] = /\bvalue="([^"]*)"/.exec(input[0])?.[1] ?? '';
  }
  return { action: form[1]!.replaceAll('&amp;', '&'), hidden };
}

const locationOf = (response: APIResponse): string | undefined => response.headers()['location'];

/**
 * Follows redirects by hand until a page (2xx) or a redirect to `stopAt` (the client's own address,
 * never fetched). Returns the last response, and the stop URL if the flow reached it.
 */
async function follow(
  request: APIRequestContext,
  first: APIResponse,
  stopAt?: string,
): Promise<{ page: APIResponse; stoppedAt?: URL }> {
  let response = first;
  for (let hops = 0; hops < 10; hops++) {
    const location = locationOf(response);
    if (response.status() < 300 || response.status() >= 400 || !location) return { page: response };
    const next = onStack(new URL(location, response.url()));
    if (stopAt && next.href.startsWith(stopAt)) return { page: response, stoppedAt: next };
    response = await request.get(next.href, { maxRedirects: 0 });
  }
  throw new Error(`more than 10 redirects from ${first.url()}`);
}

/**
 * Starts at an authorization URL (or a device verification URL), signs the person in on Keycloak's
 * form, accepts the consent page if one is shown, and returns where the flow ended: the redirect to
 * the client with its query (code, state, error), or the last page Keycloak showed.
 */
export async function signInThroughForms(
  request: APIRequestContext,
  startUrl: string,
  person: { username: string; password: string },
  options: { stopAt?: string; consent?: 'accept' | 'deny' } = {},
): Promise<{ redirect?: URL; page: APIResponse }> {
  let { page, stoppedAt } = await follow(
    request,
    await request.get(onStack(new URL(startUrl)).href, { maxRedirects: 0 }),
    options.stopAt,
  );
  for (let step = 0; step < 4 && !stoppedAt; step++) {
    const html = await page.text();
    const form = formOf(html);
    if (!form) return { page };
    const fields: Record<string, string> = { ...form.hidden };
    if (/name="username"/.test(html))
      Object.assign(fields, { username: person.username, password: person.password });
    else if (/name="accept"/.test(html)) {
      // The consent page: "Yes" posts accept, "No" posts cancel.
      if (options.consent === 'deny') fields.cancel = 'No';
      else fields.accept = 'Yes';
    } else return { page };
    const posted = await request.post(onStack(new URL(form.action, page.url())).href, {
      form: fields,
      maxRedirects: 0,
    });
    ({ page, stoppedAt } = await follow(request, posted, options.stopAt));
  }
  return { redirect: stoppedAt, page };
}

/** The authorization request of the code flow, as a URL; parameters set to undefined are left out. */
export function authorizationUrl(params: Record<string, string | undefined>): string {
  const url = new URL(oidcUrl('auth'));
  for (const [key, value] of Object.entries(params))
    if (value !== undefined) url.searchParams.set(key, value);
  return url.href;
}

/** POSTs a form to a Keycloak endpoint (token, introspect, revoke, device, logout), as clients do. */
export const postForm = (request: APIRequestContext, endpoint: string, form: Record<string, string>) =>
  request.post(oidcUrl(endpoint), { form, maxRedirects: 0 });

/** Basic credentials of a confidential client, for introspection and exchange. */
export const clientBasic = (clientId: string, secret: string): string =>
  `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`).toString('base64')}`;

/**
 * A person signed in through the command-line client, start to finish: the authorization request
 * with PKCE, Keycloak's forms, and the code exchanged with its verifier. Returns the token response.
 */
export async function signInWithPkce(
  request: APIRequestContext,
  person: { username: string; password: string },
  extra: Record<string, string> = {},
): Promise<TokenResponse> {
  const pkce = pkcePair();
  const { redirect } = await signInThroughForms(
    request,
    authorizationUrl({
      client_id: CLI.clientId,
      redirect_uri: CLI.redirectUri,
      response_type: 'code',
      scope: 'openid',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      ...extra,
    }),
    person,
    { stopAt: CLI.redirectUri },
  );
  const code = redirect?.searchParams.get('code');
  if (!code)
    throw new Error(`signInWithPkce: no code in the redirect (${redirect?.search ?? 'no redirect'})`);
  const response = await postForm(request, 'token', {
    grant_type: 'authorization_code',
    client_id: CLI.clientId,
    redirect_uri: CLI.redirectUri,
    code,
    code_verifier: pkce.verifier,
  });
  const text = await response.text();
  if (!response.ok()) throw new Error(`signInWithPkce: token → ${response.status()}: ${text.slice(0, 200)}`);
  return tokenResponse.parse(JSON.parse(text));
}
