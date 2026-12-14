'use client';

import { useSyncExternalStore } from 'react';

/**
 * The browser's time, in ms, refreshed every `everyMs`, as React's external-store hook reads it
 * (no setState in an effect). The value is rounded down to the interval, so it stays the same
 * between ticks, as the hook requires. On the server it is undefined: the server's clock and time
 * zone are not the viewer's, so a time is only ever drawn in the browser.
 */
export function useNow(everyMs: number): number | undefined {
  return useSyncExternalStore(
    (changed) => {
      const timer = setInterval(changed, everyMs);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / everyMs) * everyMs,
    () => undefined,
  );
}
