// The SAML helpers (src/lib/saml.ts) that do not need Keycloak: reading signing certificates from
// metadata, the request id from a redirect URL, the request an assertion answers, and the session a
// verified profile becomes. The sign-in itself runs end to end in tests/e2e/saml.spec.ts.
import { deflateRawSync } from 'node:zlib';
import type { Profile } from '@node-saml/node-saml';
import { describe, expect, it } from 'vitest';
import { answeredRequest, requestIdOf, sessionFromProfile, signingCertificates } from '../src/lib/saml';

describe('signing certificates from IdP metadata', () => {
  it('keeps signing keys and keys without a use, never encryption keys, without whitespace', () => {
    const metadata = `
      <md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <md:IDPSSODescriptor>
          <md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>
            MIIB SIGN
          </ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>
          <md:KeyDescriptor use="encryption"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>MIIBENC</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>
          <md:KeyDescriptor><ds:KeyInfo><ds:X509Data><ds:X509Certificate>MIIBBOTH</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>
        </md:IDPSSODescriptor>
      </md:EntityDescriptor>`;
    expect(signingCertificates(metadata)).toEqual(['MIIBSIGN', 'MIIBBOTH']);
    expect(signingCertificates('<md:EntityDescriptor/>')).toEqual([]);
  });
});

describe('the request id in a redirect-binding URL', () => {
  it('is read from the deflated, base64 AuthnRequest', () => {
    const xml =
      '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_abc123" Version="2.0"/>';
    const encoded = deflateRawSync(Buffer.from(xml)).toString('base64');
    const url = `http://localhost:8180/realms/aiqa/protocol/saml?SAMLRequest=${encodeURIComponent(encoded)}`;
    expect(requestIdOf(url)).toBe('_abc123');
    expect(requestIdOf('http://localhost:8180/realms/aiqa/protocol/saml')).toBeUndefined();
  });
});

describe('the request an assertion answers', () => {
  it('is the InResponseTo of its subject confirmation, with or without a prefix', () => {
    expect(answeredRequest('<saml:SubjectConfirmationData InResponseTo="_abc123" NotOnOrAfter="x"/>')).toBe(
      '_abc123',
    );
    expect(answeredRequest('<SubjectConfirmationData Recipient="r" InResponseTo="_def"/>')).toBe('_def');
    expect(answeredRequest('<saml:Assertion/>')).toBeUndefined();
  });
});

describe('the session a verified SAML profile becomes', () => {
  const profile = (extra: Record<string, unknown>): Profile =>
    ({
      issuer: 'http://localhost:8180/realms/aiqa',
      nameID: 'qa-viewer',
      nameIDFormat: 'x',
      ...extra,
    }) as Profile;

  it('takes the NameID, the names, the e-mail and every role, marked as a SAML sign-in', () => {
    expect(
      sessionFromProfile(
        profile({
          firstName: 'Dashboard',
          lastName: 'Viewer',
          email: 'qa-viewer@aiqa.test',
          Role: ['dashboard-viewer', 'offline_access'],
        }),
      ),
    ).toEqual({
      sub: 'qa-viewer',
      name: 'Dashboard Viewer',
      email: 'qa-viewer@aiqa.test',
      roles: ['dashboard-viewer', 'offline_access'],
      via: 'saml',
    });
  });

  it('takes a single role sent as one value, and falls back to the NameID for the name', () => {
    expect(sessionFromProfile(profile({ Role: 'dashboard-viewer' }))).toEqual({
      sub: 'qa-viewer',
      name: 'qa-viewer',
      roles: ['dashboard-viewer'],
      via: 'saml',
    });
    expect(sessionFromProfile(profile({})).roles).toEqual([]);
  });
});
