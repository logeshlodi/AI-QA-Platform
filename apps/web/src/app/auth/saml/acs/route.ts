// The SAML assertion consumer service: Keycloak posts the signed response here; it is checked
// against the sign-in this browser started, and a session cookie is set for the person it names.
import { NextResponse, type NextRequest } from 'next/server';
import { config } from '@/lib/config';
import { answeredRequest, SAML_COOKIE, samlClient, sessionFromProfile } from '@/lib/saml';
import { SESSION_COOKIE, SESSION_HOURS, sealSession, unseal } from '@/lib/session';

export const dynamic = 'force-dynamic';

interface SamlLogin {
  requestId: string;
  returnTo: string;
}

/**
 * The assertion consumer service: Keycloak POSTs its signed SAML response here. It becomes the same
 * session an OpenID Connect sign-in makes, or the person is sent to the signed-out page with why.
 */
export async function POST(request: NextRequest) {
  const fail = (reason: string) => {
    // 303: the browser follows a POST's redirect with a GET.
    const response = NextResponse.redirect(new URL(`/signed-out?error=${reason}`, config.appUrl), 303);
    response.cookies.delete({ name: SAML_COOKIE, path: '/auth/saml' });
    return response;
  };
  const login = await unseal<SamlLogin>(request.cookies.get(SAML_COOKIE)?.value);
  // No sign-in started here, or too long ago: a response nobody in this browser asked for.
  if (!login) return fail('sign-in-expired');
  const form = await request.formData().catch(() => undefined);
  const samlResponse = form?.get('SAMLResponse');
  if (typeof samlResponse !== 'string') return fail('sign-in-failed');
  let session;
  try {
    const { profile } = await samlClient().validatePostResponseAsync({ SAMLResponse: samlResponse });
    // Signed, for this audience, in time, and an answer to a request this app sent. It must also
    // answer the request this browser sent: another browser's response cannot finish this sign-in.
    if (!profile || answeredRequest(profile.getAssertionXml?.() ?? '') !== login.requestId)
      return fail('sign-in-failed');
    session = sessionFromProfile(profile);
  } catch {
    return fail('sign-in-failed');
  }
  const response = NextResponse.redirect(new URL(login.returnTo, config.appUrl), 303);
  response.cookies.delete({ name: SAML_COOKIE, path: '/auth/saml' });
  response.cookies.set(SESSION_COOKIE, await sealSession(session), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.appUrl.startsWith('https:'),
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
  return response;
}
