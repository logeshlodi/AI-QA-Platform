import path from 'node:path';

/**
 * Settings, from the environment with local defaults. The defaults match the stack's Keycloak and the
 * repository's own .aiqa folders, so `pnpm --filter @aiqa/web dev` works with no .env at all.
 */
const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

/** apps/web is two levels below the repository root. */
// Run-time data folders, not code: kept out of the build's file tracing.
const ROOT = path.resolve(
  /*turbopackIgnore: true*/ env(
    'AIQA_ROOT',
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), '..', '..'),
  ),
);

export const config = {
  /** The repository root: the release check reads its evidence files under it (/release). */
  root: ROOT,
  /** Where the app is reached in a browser; redirect URIs are built from it, never from the Host header. */
  appUrl: env('APP_URL', 'http://localhost:3200').replace(/\/$/, ''),
  auth: {
    issuer: env('AUTH_ISSUER', 'http://localhost:8180/realms/aiqa'),
    /**
     * Where the server itself reaches the issuer, when that differs from the address browsers use (in
     * Kubernetes: http://keycloak:8080/realms/aiqa). Tokens still name the public issuer.
     */
    internalIssuer: env('AUTH_ISSUER_INTERNAL', ''),
    clientId: env('AUTH_CLIENT_ID', 'web'),
    // The local realm's published test secret (infrastructure/docker/keycloak); set your own anywhere else.
    clientSecret: env('AUTH_CLIENT_SECRET', 'dev-only-web-secret'),
    /** Realm role a person needs to see the dashboard. */
    role: env('AUTH_ROLE', 'dashboard-viewer'),
    /** Realm role that may open the admin area and approve the changes the chat asks for. */
    adminRole: env('AUTH_ADMIN_ROLE', 'platform-admin'),
  },
  data: {
    historyDir: env('AIQA_HISTORY_DIR', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'history')),
    healDir: env(
      'AIQA_HEAL_DIR',
      path.join(/*turbopackIgnore: true*/ ROOT, 'packages', 'playwright-framework', '.aiqa'),
    ),
    agentLog: env(
      'AIQA_AGENT_LOG',
      path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'agents', 'runs.jsonl'),
    ),
    /** Where chat runs and approvals are logged: the agent run log, unless set apart (the specs do). */
    chatLog: env(
      'AIQA_CHAT_LOG',
      env('AIQA_AGENT_LOG', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'agents', 'runs.jsonl')),
    ),
    /** Tests quarantined through the chat, after an admin's approval. */
    quarantine: env(
      'AIQA_QUARANTINE_FILE',
      path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'quarantine.json'),
    ),
    /** Changes a viewer's chat asked for, sent to the admins to decide (four eyes). */
    requests: env(
      'AIQA_REQUESTS_FILE',
      path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'change-requests.json'),
    ),
    /** The UX scorecard the latest Allure merge wrote (pnpm report:allure). */
    uxScorecard: env(
      'AIQA_UX_SCORECARD',
      path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'ux-scorecard.json'),
    ),
    /** The last load test's k6 summary and the last mutation report: release readiness (/release). */
    k6Summary: env(
      'AIQA_K6_SUMMARY',
      path.join(/*turbopackIgnore: true*/ ROOT, 'packages', 'load-tests', 'results', 'summary.json'),
    ),
    mutationReport: env(
      'AIQA_MUTATION_REPORT',
      path.join(/*turbopackIgnore: true*/ ROOT, 'reports', 'mutation', 'mutation.json'),
    ),
    /** Feature flags and A/B variants (src/lib/flags.ts); missing means every flag is off. */
    flags: env('AIQA_WEB_FLAGS', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'web-flags.json')),
    /** The knowledge index "Ask the docs" searches (pnpm aiqa rag index); with RAG_STORE=sqlite. */
    ragIndex: env('AIQA_RAG_INDEX', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'rag', 'index.db')),
    /** Test case to automation (pnpm aiqa automate): one folder per case, read by /automate. */
    automateDir: env('AIQA_AUTOMATE_DIR', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'automate')),
    /** Orchestrated runs (pnpm aiqa orchestrate): one folder per run, read by /workflows. */
    runsDir: env('AIQA_RUNS_DIR', path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'runs')),
    /** Chat budgets and switches the admin area changes. */
    settings: env(
      'AIQA_WEB_SETTINGS',
      path.join(/*turbopackIgnore: true*/ ROOT, '.aiqa', 'web-settings.json'),
    ),
  },
  /** Outgoing mail. The default is the stack's Mailpit, which keeps every message and sends none on. */
  mail: {
    smtpUrl: env('SMTP_URL', 'smtp://localhost:1025'), // NOSONAR the local stack's Mailpit, plain SMTP by design
    from: env('MAIL_FROM', 'AI-QA Platform <no-reply@aiqa.test>'),
  },
};

/** Secret that encrypts the session cookie. Required in production; a fixed value only for `next dev`. */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (secret) throw new Error('SESSION_SECRET must be at least 32 characters.');
  if (process.env.NODE_ENV === 'production')
    throw new Error('Set SESSION_SECRET (32+ characters) to run the web app.');
  return 'dev-only-session-secret-for-next-dev-0000';
}
