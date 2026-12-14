import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { claimsOf } from '../../src/auth';
import { expect, test } from '../../src/fixtures';
import { CATALOG_EDITOR, oauthError, postForm, signInThroughForms, tokenResponse } from '../../src/oauth';

// The device authorization grant (RFC 8628): a device with no browser of its own (a TV, a CI runner's
// CLI) shows a code; the person signs in on another device and approves; the device polls for its
// token meanwhile. The person's side runs through Keycloak's forms with its own cookie jar.
//
// The editor's consent for device-cli is imported with the realm: Keycloak creates a consent the
// first time a person approves a client, and two approvals at once for the same person and client
// leave two rows, after which every approval fails (500, "More results found"). Tests run in
// parallel, so the consent exists before them. The person who says no is another user, who has
// none and so is asked.
const VIEWER = {
  username: 'qa-viewer',
  password: process.env.AIQA_VIEWER_PASSWORD ?? 'dev-only-qa-viewer-password',
};

const deviceAuthorization = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.url(),
  verification_uri_complete: z.url(),
  expires_in: z.number().positive(),
  interval: z.number().positive(),
});

test.describe(
  'OAuth 2.0: the device authorization grant',
  { tag: ['@auth', '@security', '@regression', '@team-orders'] },
  () => {
    let device: APIRequestContext;
    let phone: APIRequestContext;
    test.beforeEach(async ({ authEnabled, playwright }) => {
      test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
      device = await playwright.request.newContext();
      phone = await playwright.request.newContext();
    });
    test.afterEach(async () => {
      await device.dispose();
      await phone.dispose();
    });

    const start = async () => {
      const response = await postForm(device, 'auth/device', { client_id: 'device-cli', scope: 'openid' });
      expect(response.status()).toBe(200);
      return deviceAuthorization.parse(await response.json());
    };
    const poll = (deviceCode: string) =>
      postForm(device, 'token', {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: 'device-cli',
        device_code: deviceCode,
      });

    test('the device polls while the person has not answered, then gets a token once they approve', async () => {
      const started = await start();
      expect(started.user_code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
      expect(started.verification_uri_complete).toContain(started.user_code);

      const pending = await poll(started.device_code);
      expect(pending.status()).toBe(400);
      expect(oauthError.parse(await pending.json())).toEqual({
        error: 'authorization_pending',
        error_description: 'The authorization request is still pending',
      });

      const { page } = await signInThroughForms(phone, started.verification_uri_complete, CATALOG_EDITOR, {
        consent: 'accept',
      });
      expect(await page.text()).toMatch(/Device Login Successful/i);

      await expect
        .poll(async () => (await poll(started.device_code)).status(), {
          message: 'the device gets its token once the person approved',
          intervals: [started.interval * 1000],
          timeout: 20_000,
        })
        .toBe(200);
    });

    test('the token the device gets is for the person who approved it, and for the order service', async () => {
      const started = await start();
      await signInThroughForms(phone, started.verification_uri_complete, CATALOG_EDITOR, {
        consent: 'accept',
      });
      const granted = await poll(started.device_code);
      expect(granted.status()).toBe(200);
      const claims = claimsOf(tokenResponse.parse(await granted.json()).access_token);
      expect(claims.preferred_username).toBe(CATALOG_EDITOR.username);
      expect(claims.azp).toBe('device-cli');
      expect(claims.aud).toEqual(expect.arrayContaining(['order-service']));
    });

    test('a person who says no: the device is told access_denied, and gets no token', async () => {
      const started = await start();
      await signInThroughForms(phone, started.verification_uri_complete, VIEWER, { consent: 'deny' });
      const denied = await poll(started.device_code);
      expect(denied.status()).toBe(400);
      expect(oauthError.parse(await denied.json())).toEqual({
        error: 'access_denied',
        error_description: 'The end user denied the authorization request',
      });
    });

    test('a device code Keycloak never issued is refused: 400 invalid_grant', async () => {
      const refused = await poll('not-a-device-code');
      expect(refused.status()).toBe(400);
      expect(oauthError.parse(await refused.json()).error).toBe('invalid_grant');
    });
  },
);
