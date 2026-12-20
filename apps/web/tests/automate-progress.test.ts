import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { automateProgress, LIVE_WINDOW_MS, stageOf } from '../src/lib/automate-progress';

// Where each aiqa automate request stands (Phase 12, I8), from the files the CLI writes for a case.

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-automate-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function write(id: string, files: Record<string, string>, at?: Date) {
  const folder = path.join(dir, id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'testcase.json'), JSON.stringify({ id, title: `Title of ${id}` }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  if (at)
    for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) fs.utimesSync(path.join(entry.parentPath, entry.name), at, at);
  return folder;
}

describe('stageOf', () => {
  it('follows the pipeline from reading the case to its evidence', () => {
    expect(stageOf(write('a', {}))).toEqual({ stage: 'read' });
    expect(stageOf(write('b', { 'mapping.json': '{}' }))).toEqual({ stage: 'mapped' });
    expect(stageOf(write('c', { 'mapping.json': '{}', 'draft.spec.ts': '' }))).toEqual({ stage: 'outline' });
    expect(stageOf(write('d', { 'mapping.json': '{}', 'spec.ts': '' }))).toEqual({ stage: 'written' });
    expect(stageOf(write('e', { 'rejected.spec.ts': '' }))).toEqual({ stage: 'rejected' });
    expect(stageOf(write('f', { 'spec.ts': '', 'runs/try-1/report.json': '{}' }))).toEqual({
      stage: 'running',
    });
    expect(
      stageOf(write('g', { 'spec.ts': '', 'runs/try-1/report.json': '{}', 'run-fix.json': '{}' })),
    ).toEqual({
      stage: 'ran',
    });
    expect(
      stageOf(
        write('h', { 'spec.ts': '', 'evidence.json': JSON.stringify({ ready: true, reason: 'It passed.' }) }),
      ),
    ).toEqual({ stage: 'ready', reason: 'It passed.' });
    expect(stageOf(write('i', { 'spec.ts': '', 'evidence.json': JSON.stringify({ ready: false }) }))).toEqual(
      {
        stage: 'not-ready',
      },
    );
  });

  it('reads evidence cut short mid-write as not there yet', () => {
    expect(stageOf(write('a', { 'spec.ts': '', 'evidence.json': '{"ready": tr' }))).toEqual({
      stage: 'written',
    });
  });
});

describe('automateProgress', () => {
  it('lists the newest requests first, live only while unfinished and written to lately', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    write('old-run', { 'spec.ts': '', 'runs/try-1/x': '' }, new Date(now - LIVE_WINDOW_MS - 1000));
    write('running', { 'spec.ts': '', 'runs/try-1/x': '' }, new Date(now - 60_000));
    write('done', { 'evidence.json': JSON.stringify({ ready: true }) }, new Date(now - 30_000));
    fs.mkdirSync(path.join(dir, 'no-testcase'));
    fs.mkdirSync(path.join(dir, '..bad'));
    const cases = automateProgress(dir, now);
    expect(cases.map((c) => [c.id, c.stage, c.live])).toEqual([
      ['done', 'ready', false],
      ['running', 'running', true],
      ['old-run', 'running', false],
    ]);
    expect(cases[0]).toMatchObject({ title: 'Title of done', updatedAt: '2026-12-20T11:59:30.000Z' });
    expect(automateProgress(dir, now, 1)).toHaveLength(1);
  });

  it('shows nothing when aiqa automate has not run here', () => {
    expect(automateProgress(path.join(dir, 'missing'))).toEqual([]);
  });
});
