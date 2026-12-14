'use client';

import { sessionNotice, untilText } from '@/lib/schedule';
import { useNow } from '@/lib/use-now';

/**
 * Warns before the session ends (8 hours after signing in) and says when it has, with a link to
 * sign in again and come back to this page. Nothing is shown until the last 10 minutes, so a page
 * looks the same for most of a session. Counted on the browser's clock, every 15 s.
 */
export function SessionTimer({ expiresAt, returnTo }: { expiresAt: number; returnTo: string }) {
  const now = useNow(15_000);
  if (now === undefined) return null;
  const left = expiresAt - now;
  const notice = sessionNotice(left);
  if (notice === 'none') return null;
  const signIn = `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
  return notice === 'ended' ? (
    <div role="alert" className="aiqa-session-notice">
      Your session has ended. <a href={signIn}>Sign in again</a> to keep working.
    </div>
  ) : (
    <div role="status" className="aiqa-session-notice">
      Your session ends in {untilText(left)}. <a href={signIn}>Sign in again</a> to keep working.
    </div>
  );
}
