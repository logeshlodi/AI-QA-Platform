// Unit tests for aiqa quiz: asking, revealing the outline and scoring the marks the learner gives.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { formatList, loadProgress, runQuiz, runReview } from '../src';
import { pickQuestions } from '@aiqa/interview-learning';

describe('aiqa quiz', () => {
  it('asks, reveals the outline, and scores the marks the learner gives', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let printed = '';
    output.on('data', (chunk: Buffer) => (printed += chunk.toString()));
    // Two questions: Enter then "y" for the first, Enter then "n" for the second.
    input.end('\ny\n\nn\n');

    const result = await runQuiz({ topic: 'security', count: 2, seed: 3 }, { input, output });

    expect(result).toMatchObject({ known: 1, total: 2 });
    expect(result.missed).toHaveLength(1);
    expect(printed).toContain('A strong answer covers:');
    expect(printed).toContain('You knew 1 of 2.');
    expect(printed).toContain(result.missed[0]!.files[0]);
  });

  it('lists questions with answers for reading', () => {
    const text = formatList(pickQuestions({ topic: 'contracts', seed: 1 }));
    expect(text).toContain('[1/');
    expect(text).toContain('See it in the code:');
  });

  it('reviews due and new questions, then saves where each card goes next', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-quiz-')), 'progress.json');
    const input = new PassThrough();
    const output = new PassThrough();
    output.resume();
    input.end('\ny\n\nn\n');

    const result = await runReview(
      { topic: 'security', count: 2, seed: 3 },
      '2026-12-01',
      { input, output },
      file,
    );

    expect(result.total).toBe(2);
    const cards = Object.values(loadProgress(file));
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.due).sort()).toEqual(['2026-12-02', '2026-12-02']);
    expect(cards.map((c) => c.box)).toEqual([0, 0]);
  });

  it('says so when nothing is due', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-quiz-')), 'progress.json');
    const output = new PassThrough();
    let printed = '';
    output.on('data', (chunk: Buffer) => (printed += chunk.toString()));
    const result = await runReview(
      { topic: 'security', count: 0 },
      '2026-12-01',
      { input: new PassThrough(), output },
      file,
    );
    expect(result.total).toBe(0);
    expect(printed).toContain('Nothing is due today');
  });
});
