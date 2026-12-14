'use client';

import { localTimeText, nextRunAt, NIGHTLY_CI, untilText } from '@/lib/schedule';
import { useNow } from '@/lib/use-now';

/**
 * "Next nightly CI run: Sun 28 Mar, 02:30 BST, in 13 h 30 min", in the viewer's own time zone, from
 * the browser's clock. Drawn only in the browser (the server's time zone is not the viewer's), and
 * moved on every 30 s, so once a run's time passes the next day's is shown.
 */
export function NextNightly() {
  const ms = useNow(30_000);
  if (ms === undefined) return <p aria-live="polite">Next nightly CI run: working it out…</p>;
  const now = new Date(ms);
  const next = nextRunAt(now, NIGHTLY_CI);
  return (
    <p aria-live="polite" data-testid="next-nightly">
      Next nightly CI run: <time dateTime={next.toISOString()}>{localTimeText(next)}</time>, in{' '}
      {untilText(next.getTime() - now.getTime())}
    </p>
  );
}
