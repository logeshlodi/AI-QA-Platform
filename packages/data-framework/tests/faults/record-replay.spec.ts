import { stack } from '../../src/stack';
import { WireMock } from '../../src/wiremock';
import { expect, test } from '../../src/fixtures';

// Record and replay: WireMock proxies requests to a real service, records the answers as stubs, and
// then serves them without the service. Here the real service is our Keycloak (inside the stack, so
// nothing outside is called), and the answer recorded is its OpenID discovery document.
//
// While recording, WireMock proxies every request it is sent, the payment gateway's included, so this
// runs in the "faults" project, after the other data suites and one test at a time.

const wiremock = stack.wiremockUrl ? new WireMock(stack.wiremockUrl) : undefined;
const DISCOVERY = '/realms/aiqa/.well-known/openid-configuration';

test.describe('Service virtualisation: record and replay', { tag: ['@virtualisation'] }, () => {
  const recorded: string[] = [];

  test.beforeEach(async ({ authEnabled }) => {
    test.skip(!wiremock, 'WireMock is not part of this stack');
    test.skip(!authEnabled, 'Keycloak is not part of this stack');
    await expect.poll(() => wiremock!.isUp(), { message: 'WireMock answers' }).toBe(true);
  });

  test.afterEach(async () => {
    // Stop a recording a failed test left running, then drop what it recorded.
    await fetch(`${stack.wiremockUrl}/__admin/recordings/stop`, { method: 'POST' }).catch(() => undefined);
    for (const id of recorded.splice(0)) await wiremock?.remove(id);
  });

  test('an answer recorded from Keycloak is served again from the recording', async () => {
    await wiremock!.startRecording('http://keycloak:8080');
    const live = await fetch(`${stack.wiremockUrl}${DISCOVERY}`);
    expect(live.status).toBe(200);
    const liveBody = (await live.json()) as { issuer: string; jwks_uri: string };
    const stubs = await wiremock!.stopRecording();
    recorded.push(...stubs.map((s) => s.id));

    expect(stubs.map((s) => s.urlPath)).toEqual([DISCOVERY]);

    // Recording has stopped, so this answer comes from the stub, not from Keycloak.
    const replayed = await fetch(`${stack.wiremockUrl}${DISCOVERY}`);
    expect(replayed.status).toBe(200);
    expect(await replayed.json()).toEqual(liveBody);
    expect(liveBody.issuer).toMatch(/\/realms\/aiqa$/);
  });
});
