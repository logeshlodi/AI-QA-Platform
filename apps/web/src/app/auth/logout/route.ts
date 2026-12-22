// Signs out of the app and then Keycloak, only when the person asked for it.
import * as client from 'openid-client';
import { NextResponse, type NextRequest } from 'next/server';
import { config } from '@/lib/config';
import { oidc, signedOutUrl } from '@/lib/oidc';
import { openSession, SESSION_COOKIE } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Ends the app's session, then Keycloak's, so the next sign-in asks for the password again.
 *
 * Only for a sign-out the person asked for: a link in the app (Sec-Fetch-Site: same-origin) or the
 * address typed in (none). Another site that sends the browser here (cross-site) is a forged request,
 * logout CSRF: it would sign the person out, the first step of tricking them into signing in again
 * somewhere else. That navigation goes to the home page instead, still signed in. Browsers too old to
 * send Sec-Fetch-Site are treated as before.
 */
export async function GET(request: NextRequest) {
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    return NextResponse.redirect(new URL('/', config.appUrl));
  const session = await openSession(request.cookies.get(SESSION_COOKIE)?.value);
  let target = signedOutUrl();
  // A SAML sign-in ends here: Keycloak's SAML session is ended by its own logout, which this app
  // does not ask for (no single logout), so the next SAML sign-in may not ask for the password.
  if (session?.via === 'saml') {
    const response = NextResponse.redirect(target);
    response.cookies.delete(SESSION_COOKIE);
    return response;
  }
  try {
    target = client
      .buildEndSessionUrl(await oidc(), {
        post_logout_redirect_uri: signedOutUrl(),
        ...(session?.idToken ? { id_token_hint: session.idToken } : {}),
      })
      .toString();
  } catch {
    // Keycloak unreachable: the app's own session still ends.
  }
  const response = NextResponse.redirect(target);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
