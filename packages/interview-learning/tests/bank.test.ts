// Unit tests for the question bank and for picking questions.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_QUESTIONS,
  CHAPTER_QUESTIONS,
  coverage,
  dueQuestions,
  formatAnswer,
  KINDS,
  LEVELS,
  pickQuestions,
  QUESTIONS,
  review,
  TOPICS,
} from '../src';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('question bank', () => {
  it('has unique ids of the form <topic>-<n>, across the hand-written and chapter questions', () => {
    const ids = ALL_QUESTIONS.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const q of ALL_QUESTIONS) expect(q.id).toMatch(new RegExp(`^${q.topic}-\\d+$`));
  });

  it('has more than 500 questions, with every level and every kind', () => {
    expect(ALL_QUESTIONS.length).toBeGreaterThan(500);
    for (const level of LEVELS)
      expect(
        ALL_QUESTIONS.some((q) => q.level === level),
        level,
      ).toBe(true);
    for (const kind of KINDS)
      expect(
        ALL_QUESTIONS.some((q) => q.kind === kind),
        kind,
      ).toBe(true);
  });

  it('gives every chapter question an answer and the chapter it comes from', () => {
    for (const q of CHAPTER_QUESTIONS) {
      expect(q.outline[0]?.length, q.id).toBeGreaterThan(1);
      expect(q.files[0], q.id).toMatch(/^docs\/learning\/.+\.md$/);
    }
  });

  it('covers every topic on the learning path, with at least three questions each', () => {
    for (const [topic, byLevel] of Object.entries(coverage())) {
      const total = LEVELS.reduce((n, l) => n + byLevel[l], 0);
      expect(total, topic).toBeGreaterThanOrEqual(3);
    }
  });

  it('points only at files that exist, so an answer never sends you nowhere', () => {
    const missing = ALL_QUESTIONS.flatMap((q) =>
      q.files.filter((f) => !fs.existsSync(path.join(ROOT, f))).map((f) => `${q.id}: ${f}`),
    );
    expect(missing).toEqual([]);
  });

  it('names only labs that exist', () => {
    for (const q of QUESTIONS.filter((x) => x.lab)) {
      expect(fs.existsSync(path.join(ROOT, 'packages/examples/labs', q.lab!)), q.id).toBe(true);
    }
  });

  it('gives every question an outline of at least three points', () => {
    for (const q of QUESTIONS) expect(q.outline.length, q.id).toBeGreaterThanOrEqual(3);
  });

  it('uses the topics the learning path lists', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'docs/learning/README.md'), 'utf8');
    for (const topic of TOPICS) expect(readme, topic).toContain(`\`${topic}\``);
  });
});

describe('pickQuestions', () => {
  it('filters by topic and level', () => {
    const picked = pickQuestions({ topic: 'security', level: 'intermediate', seed: 1 });
    expect(picked.length).toBeGreaterThan(0);
    for (const q of picked) expect([q.topic, q.level]).toEqual(['security', 'intermediate']);
  });

  it('filters by kind', () => {
    const picked = pickQuestions({ kind: 'debugging', seed: 1 });
    expect(picked.length).toBeGreaterThan(0);
    for (const q of picked) expect(q.kind).toBe('debugging');
  });

  it('repeats the same order for the same seed and limits the count', () => {
    const a = pickQuestions({ seed: 42, count: 5 }).map((q) => q.id);
    expect(a).toHaveLength(5);
    expect(pickQuestions({ seed: 42, count: 5 }).map((q) => q.id)).toEqual(a);
    expect(pickQuestions({ seed: 43, count: 5 }).map((q) => q.id)).not.toEqual(a);
  });

  it('formats an answer with its files and lab command', () => {
    const q = QUESTIONS.find((x) => x.id === 'waiting-3')!;
    const text = formatAnswer(q);
    expect(text).toContain('eslint.config.mjs');
    expect(text).toContain('pnpm lab 04');
  });
});

describe('spaced repetition', () => {
  const [a, b, c] = QUESTIONS;

  it('moves a known card up a box and further away, and a missed one back to tomorrow', () => {
    let p = review({}, a!.id, true, '2026-12-01');
    expect(p[a!.id]).toEqual({ box: 0, due: '2026-12-02' });
    p = review(p, a!.id, true, '2026-12-02');
    expect(p[a!.id]).toEqual({ box: 1, due: '2026-12-04' });
    p = review(p, a!.id, false, '2026-12-04');
    expect(p[a!.id]).toEqual({ box: 0, due: '2026-12-05' });
  });

  it('never goes past the last box', () => {
    let p = {};
    for (let i = 0; i < 8; i++) p = review(p, a!.id, true, '2026-12-01');
    expect(p).toEqual({ [a!.id]: { box: 4, due: '2026-12-17' } });
  });

  it('asks due cards first, oldest first, then new ones, and leaves out cards not yet due', () => {
    const progress = {
      [a!.id]: { box: 1, due: '2026-12-03' },
      [b!.id]: { box: 0, due: '2026-12-01' },
      [c!.id]: { box: 2, due: '2026-12-20' },
    };
    const picked = dueQuestions(QUESTIONS.slice(0, 4), progress, '2026-12-05').map((q) => q.id);
    expect(picked).toEqual([b!.id, a!.id, QUESTIONS[3]!.id]);
  });
});
