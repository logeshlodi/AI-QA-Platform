/**
 * SAML 2.0 sign-in through the stack's Keycloak, beside the OpenID Connect one (the token matrix's
 * SAML row). The app is the service provider `aiqa-web-saml`: it sends an AuthnRequest with the
 * redirect binding and takes Keycloak's signed response at /auth/saml/acs (the POST binding).
 *
 * node-saml checks what SAML security rests on: the response and the assertion are signed with
 * Keycloak's realm key (read from its SAML descriptor, never from the response itself), the
 * assertion is for this audience, from the expected issuer, within its time window, and answers a
 * request this app sent (InResponseTo, each id good once). On top, the request id is kept in the
 * browser's sealed cookie, so a response can only finish the sign-in that this browser started.
 */
import { inflateRawSync } from 'node:zlib';
import { InMemoryCacheProvider, SAML, ValidateInResponseTo, type Profile } from '@node-saml/node-saml';
import { config } from './config';
import type { Session } from './session';

/** The service provider's entity id, which is also the Keycloak client id. */
export const SAML_ENTITY_ID = 'aiqa-web-saml';
export const SAML_COOKIE = 'aiqa_saml';
/** How long a started sign-in may take, and how long its request id is remembered. */
export const SAML_REQUEST_MINUTES = 10;

export const acsUrl = () => `${config.appUrl}/auth/saml/acs`;

/**
 * The signing certificates in an IdP's SAML metadata, as base64 DER. Only KeyDescriptors for signing
 * (or with no use, which means both), never encryption keys.
 */
export function signingCertificates(metadata: string): string[] {
  const certificates: string[] = [];
  const descriptors =
    metadata.match(/<(?:md:)?KeyDescriptor\b[^>]*>[\s\S]*?<\/(?:md:)?KeyDescriptor>/g) ?? [];
  for (const descriptor of descriptors) {
    const use = /\buse="([^"]+)"/.exec(descriptor)?.[1];
    if (use && use !== 'signing') continue;
    const cert = /<(?:ds:)?X509Certificate>([\s\S]*?)<\/(?:ds:)?X509Certificate>/.exec(descriptor)?.[1];
    if (cert) certificates.push(cert.replace(/\s+/g, ''));
  }
  return certificates;
}

let certificates: Promise<string[]> | undefined;

/** Keycloak's signing certificates, from its descriptor; fetched again after a failure. */
function idpCertificates(): Promise<string[]> {
  const base = config.auth.internalIssuer || config.auth.issuer;
  certificates ??= fetch(`${base}/protocol/saml/descriptor`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`SAML descriptor: HTTP ${response.status}`);
      const found = signingCertificates(await response.text());
      if (found.length === 0) throw new Error('SAML descriptor: no signing certificate');
      return found;
    })
    .catch((error: unknown) => {
      certificates = undefined;
      throw error;
    });
  return certificates;
}

/** The ids of the requests sent, each good for one response within the sign-in time. */
const sentRequests = new InMemoryCacheProvider({ keyExpirationPeriodMs: SAML_REQUEST_MINUTES * 60_000 });

let client: SAML | undefined;

export function samlClient(): SAML {
  client ??= new SAML({
    entryPoint: `${config.auth.issuer}/protocol/saml`,
    issuer: SAML_ENTITY_ID,
    callbackUrl: acsUrl(),
    idpIssuer: config.auth.issuer,
    idpCert: (done) => {
      idpCertificates().then(
        (found) => done(null, found),
        (error: unknown) => done(error as Error),
      );
    },
    audience: SAML_ENTITY_ID,
    wantAuthnResponseSigned: true,
    wantAssertionsSigned: true,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: SAML_REQUEST_MINUTES * 60_000,
    cacheProvider: sentRequests,
    acceptedClockSkewMs: 5_000,
    identifierFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified',
    disableRequestedAuthnContext: true,
    signatureAlgorithm: 'sha256',
  });
  return client;
}

/** The ID of the AuthnRequest inside a redirect-binding URL (SAMLRequest: deflated, then base64). */
export function requestIdOf(authorizeUrl: string): string | undefined {
  const encoded = new URL(authorizeUrl).searchParams.get('SAMLRequest');
  if (!encoded) return undefined;
  const xml = inflateRawSync(Buffer.from(encoded, 'base64')).toString('utf8');
  return /<(?:samlp:)?AuthnRequest\b[^>]*\bID="([^"]+)"/.exec(xml)?.[1];
}

/** The InResponseTo the verified assertion names: which request it answers. */
export function answeredRequest(assertionXml: string): string | undefined {
  return /<(?:saml2?:)?SubjectConfirmationData\b[^>]*\bInResponseTo="([^"]+)"/.exec(assertionXml)?.[1];
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

/** The app's session from a verified SAML profile: NameID, names, e-mail and realm roles (Role). */
export function sessionFromProfile(profile: Profile): Session {
  const roles = profile.Role;
  const name = [text(profile.firstName), text(profile.lastName)].filter(Boolean).join(' ');
  const email = text(profile.email);
  return {
    sub: profile.nameID,
    name: name || profile.nameID,
    ...(email ? { email } : {}),
    roles: (Array.isArray(roles) ? roles : [roles]).filter((r): r is string => typeof r === 'string'),
    via: 'saml',
  };
}
