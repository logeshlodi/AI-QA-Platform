import { ISSUER } from './users';

/**
 * The few Keycloak admin calls the e-mail spec needs, as the stack's bootstrap admin (admin / admin
 * in infrastructure/docker/stack.compose.yml; a local test instance, never a real one).
 */
const BASE = ISSUER.replace(/\/realms\/[^/]+$/, '');
const REALM = ISSUER.split('/').at(-1)!;

async function adminToken(): Promise<string> {
  const response = await fetch(`${BASE}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.KEYCLOAK_ADMIN_USER ?? 'admin',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Keycloak admin token: HTTP ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

/**
 * What an administrator does from the Keycloak console with "Send email > Update Password": Keycloak
 * mails the user a one-time link to choose a new password.
 */
export async function sendUpdatePasswordEmail(username: string): Promise<void> {
  const token = await adminToken();
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const users = await fetch(
    `${BASE}/admin/realms/${REALM}/users?exact=true&username=${encodeURIComponent(username)}`,
    { headers, signal: AbortSignal.timeout(10_000) },
  );
  const [user] = (await users.json()) as { id: string }[];
  if (!user)
    throw new Error(`no user ${username} in realm ${REALM}: recreate Keycloak so the realm imports again`);
  const sent = await fetch(
    `${BASE}/admin/realms/${REALM}/users/${user.id}/execute-actions-email?lifespan=600`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(['UPDATE_PASSWORD']),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!sent.ok)
    throw new Error(`Keycloak could not send the e-mail: HTTP ${sent.status} ${await sent.text()}`);
}
