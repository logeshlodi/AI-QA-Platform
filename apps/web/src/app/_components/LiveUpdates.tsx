'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * Keeps a page up to date while work runs: listens to the page's progress stream and refreshes the
 * page's server render on each change, so the steps fill in as they finish. Says when it stopped.
 */
export function LiveUpdates({ src, label }: { src: string; label: string }) {
  const router = useRouter();
  const [state, setState] = useState<'live' | 'ended'>('live');
  useEffect(() => {
    const events = new EventSource(src);
    events.addEventListener('progress', () => router.refresh());
    events.addEventListener('end', () => {
      events.close();
      setState('ended');
      router.refresh();
    });
    // A dropped stream is not retried for ever: the page still shows the last state.
    events.onerror = () => {
      events.close();
      setState('ended');
    };
    return () => events.close();
  }, [src, router]);
  return (
    <p className="aiqa-test__meta" role="status" aria-live="polite">
      {state === 'live' ? `Live: ${label}` : 'Live updates stopped. Reload the page to see the latest.'}
    </p>
  );
}
