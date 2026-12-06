// Auth at scale: each virtual user fetches its token once and reuses it until shortly before it
// expires, as a real client does. Fetching a token per request would load Keycloak more than the
// service under test and measure the wrong thing. auth_token_fetches shows how many were fetched.
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { AUTH_TOKEN_URL } from './config.js';

const fetches = new Counter('auth_token_fetches');
let token;
let renewAt = 0;

/** A catalog-admin token from the local test realm (client credentials), or none without Keycloak. */
export function adminToken() {
  if (!AUTH_TOKEN_URL) return undefined;
  if (token && Date.now() < renewAt) return token;
  const res = http.post(
    AUTH_TOKEN_URL,
    {
      grant_type: 'client_credentials',
      client_id: 'catalog-admin-cli',
      client_secret: 'dev-only-catalog-admin-cli-secret', // the realm's fixed, published, dev-only secret
    },
    { tags: { name: 'POST token' } },
  );
  if (res.status !== 200) throw new Error(`no token from ${AUTH_TOKEN_URL}: ${res.status} ${res.body}`);
  fetches.add(1);
  token = res.json('access_token');
  // Renew 30 s before it expires (Keycloak says how long it lives), or after 4 minutes.
  const lifetime = Number(res.json('expires_in')) || 300;
  renewAt = Date.now() + Math.max(lifetime - 30, 10) * 1000;
  return token;
}

export const adminHeaders = () => {
  const t = adminToken();
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) };
};

/** Test-only: forget the token, as a new VU would. */
export function resetToken() {
  token = undefined;
  renewAt = 0;
}
