import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test } from '../../src/fixtures';

/**
 * Test locks: tests that share a lock name never run at the same time, even in
 * different files or projects, while everything else stays parallel. Use one for a
 * resource that cannot take two writers: a shared account, a settings page, a file.
 * The built-in '-exclusive-' lock goes further and runs a test only when no other test is running.
 *
 * --shuffle: `pnpm test:shuffle` runs files and parallel tests in a random order and prints
 * the seed; `pnpm test:shuffle 1234` replays that order. Tests that pass only in file order
 * have a hidden dependency on each other, and shuffling is how you find them.
 */
// In the package's own .aiqa folder, not the shared temp folder: every worker and project sees it.
const MARKER = path.resolve(__dirname, '..', '..', '.aiqa', 'lock-demo.marker');
const STALE_MS = 30_000;

/** Creates the marker; 'wx' throws EEXIST when it is already there, unless a killed run left it stale. */
function claimMarker(): void {
  fs.mkdirSync(path.dirname(MARKER), { recursive: true });
  try {
    fs.closeSync(fs.openSync(MARKER, 'wx'));
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  // A marker left by a killed run is taken over through the file already open: its age is read
  // and its time renewed on the same descriptor, so no second look-up by name can find a different
  // file in between (a check-then-use race).
  const fd = fs.openSync(MARKER, 'r+');
  try {
    if (Date.now() - fs.fstatSync(fd).mtimeMs <= STALE_MS)
      throw Object.assign(new Error(`EEXIST: ${MARKER} is held`), { code: 'EEXIST' });
    const now = new Date();
    fs.futimesSync(fd, now, now);
  } finally {
    fs.closeSync(fd);
  }
}

/** Stands in for a resource with room for one user: creating the marker fails if someone else holds it. */
async function useSharedResource(): Promise<void> {
  claimMarker();
  try {
    // review-ok: holds the shared resource long enough for a second test to collide
    await sleep(400);
  } finally {
    fs.rmSync(MARKER, { force: true });
  }
}

test.describe('test locks', { tag: '@lab' }, () => {
  test.describe.configure({ mode: 'parallel' });

  for (const writer of ['first', 'second', 'third']) {
    test(
      `the ${writer} writer gets the shared resource to itself`,
      { lock: 'shared-report-file' },
      async () => {
        // Remove the lock and these collide whenever two workers run them together.
        await expect(useSharedResource()).resolves.toBeUndefined();
      },
    );
  }
});
