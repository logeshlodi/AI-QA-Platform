// The prompt library (Phase 11, Sprint A0): every system prompt has a version, the lock file keeps
// the hash of each version ever accepted, and every model run in the run log names the prompt it sent.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  askModel,
  checkPromptLock,
  extendPromptLock,
  MemoryRunLog,
  promptLibrary,
  type PromptLock,
  promptRef,
  PROMPT_VERSIONS,
} from '../src';
import { scriptedModel } from './mock';

const LOCK_FILE = path.join(__dirname, '__snapshots__', 'prompts', 'versions.lock.json');

/** The committed lock, or an empty one when the file does not exist yet. */
function readLock(): PromptLock {
  try {
    return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')) as PromptLock;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

describe('prompt lock', () => {
  it('records the hash of every prompt version, and no text changed without a version bump', () => {
    const library = promptLibrary();
    const lock = readLock();
    // Like a new snapshot: a new version is written on a local run and must be committed. CI never
    // writes, so a version that was not committed fails there.
    if (!process.env.CI) {
      const next = extendPromptLock(library, lock);
      if (JSON.stringify(next) !== JSON.stringify(lock)) {
        // Written whole in one call; a missing file was read as an empty lock above.
        fs.writeFileSync(LOCK_FILE, `${JSON.stringify(next, null, 2)}\n`, { flag: 'w' });
        Object.assign(lock, next);
      }
    }
    expect(checkPromptLock(library, lock).map((p) => p.message)).toEqual([]);
  });

  it('covers every prompt id, each with a text', () => {
    const library = promptLibrary();
    expect(library.map((p) => p.id)).toEqual(Object.keys(PROMPT_VERSIONS).sort((a, b) => a.localeCompare(b)));
    for (const p of library) expect(p.text.length, p.id).toBeGreaterThan(50);
  });

  const lib = [{ id: 'triage' as const, version: 1, text: 'x', sha256: 'aaa' }];

  it('names a changed text whose version stayed the same, and says how to fix it', () => {
    const [problem] = checkPromptLock(lib, { triage: { '1': 'bbb' } });
    expect(problem).toMatchObject({ id: 'triage', kind: 'changed-without-bump' });
    expect(problem!.message).toMatch(/Bump triage to 2 in .*prompt-versions\.ts/);
  });

  it('names a version missing from the lock, and an id the library no longer has', () => {
    expect(checkPromptLock(lib, { old: { '1': 'ccc' } }).map((p) => p.kind)).toEqual([
      'not-locked',
      'unknown-in-lock',
    ]);
  });

  it('adds new versions to the lock without changing the hash of an old one', () => {
    const bumped = [{ ...lib[0]!, version: 2, sha256: 'ddd' }];
    expect(extendPromptLock(bumped, { triage: { '1': 'aaa' } })).toEqual({
      triage: { '1': 'aaa', '2': 'ddd' },
    });
    expect(extendPromptLock(lib, { triage: { '1': 'zzz' } })).toEqual({ triage: { '1': 'zzz' } });
  });
});

describe('prompt version in the run log', () => {
  it('labels a prompt, with the retrieve hint when it was appended', () => {
    expect(promptRef('triage')).toBe(`triage@${PROMPT_VERSIONS.triage}`);
    expect(promptRef('triage', { retrieve: true })).toBe(
      `triage@${PROMPT_VERSIONS.triage}+retrieve@${PROMPT_VERSIONS.retrieve}`,
    );
  });

  const call = {
    system: 'You answer.',
    prompt: 'Question',
    output: z.object({ ok: z.boolean() }),
    logInput: {},
    promptRef: 'flaky@1',
  };

  it('keeps the prompt on a model run and on a failed model call', async () => {
    const log = new MemoryRunLog();
    await askModel('flaky', call, {
      model: { model: scriptedModel([{ answer: { ok: true } }]).model, label: 'mock' },
      log,
    });
    await askModel('flaky', call, {
      model: { model: scriptedModel([{ fail: 'boom' }]).model, label: 'mock' },
      log,
    });
    expect(log.read().map((r) => [r.source, r.prompt])).toEqual(
      expect.arrayContaining([
        ['model', 'flaky@1'],
        ['rules', 'flaky@1'],
      ]),
    );
  });

  it('leaves it off a run that never called a model', async () => {
    const log = new MemoryRunLog();
    await askModel('flaky', call, { log });
    expect(log.read()[0]!.prompt).toBeUndefined();
  });
});
