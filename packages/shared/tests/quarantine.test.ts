// Unit tests for quarantine.json and matching tests against it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  playwrightQuarantine,
  quarantineMode,
  quarantinePattern,
  readQuarantine,
  writeQuarantine,
  type QuarantinedTest,
} from '../src';

const dirs: string[] = [];
const file = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-quarantine-'));
  dirs.push(dir);
  return path.join(dir, 'quarantine.json');
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const entry = (title: string, suite = 'ui'): QuarantinedTest => ({
  title,
  suite,
  reason: 'fails 1 in 10 on the cart total',
  addedBy: 'flaky-hunter',
  since: '2026-12-01T00:00:00.000Z',
  releaseAfter: 10,
});

describe('quarantine.json', () => {
  it('no file means no quarantined tests; written entries read back sorted, defaults filled', () => {
    const f = file();
    expect(readQuarantine(f)).toEqual([]);
    writeQuarantine([entry('b test'), entry('a test')], f);
    expect(readQuarantine(f).map((t) => t.title)).toEqual(['a test', 'b test']);
    fs.writeFileSync(
      f,
      JSON.stringify({
        tests: [{ title: 'x', reason: 'r', addedBy: 'me', since: '2026-12-01T00:00:00.000Z' }],
      }),
    );
    expect(readQuarantine(f)[0]).toMatchObject({ suite: 'ui', releaseAfter: 10 });
  });

  it('a file that does not match the schema is an error, not an empty quarantine', () => {
    const f = file();
    fs.writeFileSync(f, JSON.stringify({ tests: [{ title: '' }] }));
    expect(() => readQuarantine(f)).toThrow();
  });
});

describe('matching quarantined tests', () => {
  it('matches the titles of one suite, literally, and the @quarantine tag', () => {
    const pattern = quarantinePattern(
      [entry('the total is $9.99 (with tax)'), entry('other suite', 'api')],
      'ui',
    );
    expect(pattern.test('cart.spec.ts the total is $9.99 (with tax)')).toBe(true);
    expect(pattern.test('the total is $9X99 (with tax)')).toBe(false); // the dot is not a wildcard
    expect(pattern.test('other suite')).toBe(false);
    expect(pattern.test('login works @smoke @quarantine')).toBe(true);
  });

  it('leaves them out by default, runs only them for the quarantine job, everything on request', () => {
    const f = file();
    writeQuarantine([entry('flaky one')], f);
    const exclude = playwrightQuarantine('ui', { env: {}, file: f });
    expect(exclude.grep).toBeUndefined();
    expect(exclude.grepInvert?.test('flaky one')).toBe(true);
    const only = playwrightQuarantine('ui', { env: { AIQA_QUARANTINE: 'only' }, file: f });
    expect(only.grepInvert).toBeUndefined();
    expect(only.grep?.test('flaky one')).toBe(true);
    expect(playwrightQuarantine('ui', { env: { AIQA_QUARANTINE: 'include' }, file: f })).toEqual({});
    expect(() => quarantineMode({ AIQA_QUARANTINE: 'skip' })).toThrow(/exclude, only or include/);
  });
});
