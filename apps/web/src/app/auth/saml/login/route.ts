// Starts a SAML 2.0 sign-in with Keycloak (the token matrix's SAML row).
import { NextResponse, type NextRequest } from 'next/server';
import { requestIdOf, SAML_COOKIE, SAML_REQUEST_MINUTES, samlClient } from '@/lib/saml';
import { safeReturnTo, seal } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Starts a SAML sign-in: an AuthnRequest to Keycloak with the redirect binding. Its id and the page to
 * return to are kept in a sealed cookie, so the response can only finish a sign-in this browser began.
 */
export async function GET(request: NextRequest) {
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get('returnTo'));
  let url: string;
  try {
    url = await samlClient().getAuthorizeUrlAsync('', {});
  } catch {
    return NextResponse.redirect(new URL('/signed-out?error=idp-unreachable', request.url));
  }
  const requestId = requestIdOf(url);
  if (!requestId) return NextResponse.redirect(new URL('/signed-out?error=sign-in-failed', request.url));
  const https = request.nextUrl.protocol === 'https:';
  const response = NextResponse.redirect(url);
  response.cookies.set(SAML_COOKIE, await seal({ requestId, returnTo }, `${SAML_REQUEST_MINUTES}m`), {
    httpOnly: true,
    // Keycloak POSTs the response back. Here it is the same site (localhost); an identity provider on
    // another site needs SameSite=None, which browsers allow only with Secure, so only over HTTPS.
    sameSite: https ? 'none' : 'lax',
    secure: https,
    path: '/auth/saml',
    maxAge: SAML_REQUEST_MINUTES * 60,
  });
  return response;
}
