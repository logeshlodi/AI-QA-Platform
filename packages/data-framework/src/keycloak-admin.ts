/**
 * The few Keycloak admin calls the suites need, through the admin REST API of the stack's Keycloak:
 * read the test realm's token settings and change them for a run. The admin account is the stack's
 * dev-only bootstrap admin (infrastructure/docker/stack.compose.yml), or AIQA_KEYCLOAK_ADMIN_USER and
 * AIQA_KEYCLOAK_ADMIN_PASSWORD for any other Keycloak.
 */
import { z } from 'zod';
import { stack } from './stack';
import { redactCredentials } from './token-manager';

const REALM = 'aiqa';
const tokenAnswer = z.object({ access_token: z.string().min(1) });

/** The realm's refresh-token rotation: Keycloak's "Revoke Refresh Token" and "Refresh Token Max Reuse". */
export const rotationSettings = z.object({
  revokeRefreshToken: z.boolean().default(false),
  refreshTokenMaxReuse: z.number().int().min(0).default(0),
});
export type RotationSettings = z.infer<typeof rotationSettings>;

/** The Keycloak base URL, from the token URL the suites already use (…/realms/aiqa/protocol/…). */
export const keycloakUrl = (): string => stack.tokenUrl.replace(/\/realms\/.*$/, '');

export class KeycloakAdmin {
  constructor(
    private readonly baseUrl = keycloakUrl(),
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private async headers(): Promise<Record<string, string>> {
    const response = await fetch(`${this.baseUrl}/realms/master/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: this.env.AIQA_KEYCLOAK_ADMIN_USER ?? 'admin',
        password: this.env.AIQA_KEYCLOAK_ADMIN_PASSWORD ?? 'admin',
      }),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`KeycloakAdmin sign-in → ${response.status}: ${redactCredentials(text.slice(0, 200))}`);
    return { authorization: `Bearer ${tokenAnswer.parse(JSON.parse(text)).access_token}` };
  }

  async rotation(): Promise<RotationSettings> {
    const response = await fetch(`${this.baseUrl}/admin/realms/${REALM}`, { headers: await this.headers() });
    if (!response.ok) throw new Error(`KeycloakAdmin.rotation → ${response.status}`);
    return rotationSettings.parse(await response.json());
  }

  /** Changes only the two rotation settings; every other realm setting stays as it is. */
  async setRotation(settings: RotationSettings): Promise<void> {
    const response = await fetch(`${this.baseUrl}/admin/realms/${REALM}`, {
      method: 'PUT',
      headers: { ...(await this.headers()), 'content-type': 'application/json' },
      body: JSON.stringify(rotationSettings.parse(settings)),
    });
    if (!response.ok)
      throw new Error(`KeycloakAdmin.setRotation → ${response.status}: ${await response.text()}`);
  }
}
