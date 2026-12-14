#!/usr/bin/env node
// Refresh-token rotation, on for a few tests only (pnpm test:rotation).
//
// Keycloak switches rotation ("Revoke Refresh Token") for a whole realm, not per client, and the rest
// of the suites run with it off. This script:
//   1. reads the test realm's rotation settings and switches rotation on, one use per refresh token;
//   2. runs the data suites' `rotation` project (packages/data-framework/tests/rotation/), which skips
//      itself unless rotation is on;
//   3. runs the web app's sign-in suite (apps/web, projects sign-in and auth) against the same realm,
//      so its sign-in and sign-out are known to work with rotation on;
//   4. puts the settings back as they were, whatever happened, and exits non-zero if any step failed.
//
// Nothing else may use the stack meanwhile (the CI lock): every token the realm hands out rotates
// while it runs. Needs the stack's Keycloak on http://localhost:8180 (KEYCLOAK_URL to change it);
// the admin account is the stack's dev-only one, or AIQA_KEYCLOAK_ADMIN_USER / _PASSWORD.
import { spawnSync } from 'node:child_process';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8180'; // NOSONAR the local stack, plain HTTP by design
const REALM = `${KEYCLOAK}/admin/realms/aiqa`;

async function adminHeaders() {
  const response = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.AIQA_KEYCLOAK_ADMIN_USER ?? 'admin',
      password: process.env.AIQA_KEYCLOAK_ADMIN_PASSWORD ?? 'admin',
    }),
  });
  if (!response.ok) throw new Error(`Keycloak admin sign-in → ${response.status}`);
  const { access_token: token } = await response.json();
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

async function rotation() {
  const response = await fetch(REALM, { headers: await adminHeaders() });
  if (!response.ok) throw new Error(`reading the realm → ${response.status}`);
  const realm = await response.json();
  return {
    revokeRefreshToken: realm.revokeRefreshToken ?? false,
    refreshTokenMaxReuse: realm.refreshTokenMaxReuse ?? 0,
  };
}

async function setRotation(settings) {
  const response = await fetch(REALM, {
    method: 'PUT',
    headers: await adminHeaders(),
    body: JSON.stringify(settings),
  });
  if (!response.ok) throw new Error(`changing the realm → ${response.status}: ${await response.text()}`);
}

function run(label, args) {
  console.log(`\n▶ ${label}: pnpm ${args.join(' ')}`);
  // shell: true so `pnpm` resolves to pnpm.cmd on Windows; the arguments are fixed, not user input.
  const result = spawnSync('pnpm', args, { stdio: 'inherit', shell: true });
  return result.status === 0;
}

const before = await rotation();
console.log(`rotation before: ${JSON.stringify(before)}`);
const results = [];
try {
  await setRotation({ revokeRefreshToken: true, refreshTokenMaxReuse: 0 });
  console.log('rotation on: one use per refresh token');
  results.push([
    'rotation specs',
    run('rotation specs', [
      '--filter',
      '@aiqa/data-framework',
      'exec',
      'playwright',
      'test',
      '--project=rotation',
    ]),
  ]);
  results.push([
    'web sign-in suite',
    run('web sign-in suite', [
      '--filter',
      '@aiqa/web',
      'exec',
      'playwright',
      'test',
      '--project=sign-in',
      '--project=auth',
    ]),
  ]);
} finally {
  await setRotation(before);
  const after = await rotation();
  console.log(`\nrotation restored: ${JSON.stringify(after)}`);
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    console.error('the realm did not go back to its settings: fix it in the Keycloak admin console');
    process.exitCode = 2;
  }
}
for (const [label, ok] of results) console.log(`${ok ? '✔' : '✘'} ${label}`);
if (results.some(([, ok]) => !ok)) process.exitCode = 1;
