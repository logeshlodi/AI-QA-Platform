// The answer cache: the same request to the same model is asked once; anything that changes the
// answer (model, agent, system prompt, prompt) asks again, and a kept answer that no longer fits the
// agent's schema is never trusted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AnswerCache, answerKey, askModel, chooseModel, MemoryRunLog } from '../src';
import { scriptedModel } from './mock';

const schema = z.object({ label: z.string() });
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function tempCache(): AnswerCache {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answer-cache-'));
  dirs.push(dir);
  return new AnswerCache(dir);
}

function scripted(cache: AnswerCache, labels: string[]) {
  const s = scriptedModel(labels.map((label) => ({ answer: { label } })));
  return { choice: { label: 'scripted', model: s.model, cache }, prompts: s.prompts };
}

const ask = (choice: Parameters<typeof askModel>[2]['model'], prompt: string, log = new MemoryRunLog()) =>
  askModel(
    'triage',
    { system: 'Label it.', prompt, output: schema, logInput: { prompt } },
    { model: choice, log },
  );

describe('answer cache', () => {
  it('asks the model once for the same request and logs the second answer as cached', async () => {
    const cache = tempCache();
    const { choice, prompts } = scripted(cache, ['first', 'second']);
    const log = new MemoryRunLog();
    expect((await ask(choice, 'a failure', log)).output).toEqual({ label: 'first' });
    expect((await ask(choice, 'a failure', log)).output).toEqual({ label: 'first' });
    expect(prompts).toHaveLength(1);
    expect(log.records.map((r) => [r.source, r.cached ?? false])).toEqual([
      ['model', false],
      ['model', true],
    ]);
  });

  it('asks again when the prompt or the model differs', async () => {
    const cache = tempCache();
    const { choice, prompts } = scripted(cache, ['first', 'second', 'third']);
    await ask(choice, 'a failure', undefined);
    expect((await ask(choice, 'another failure')).output).toEqual({ label: 'second' });
    expect((await ask({ ...choice, label: 'other-model' }, 'a failure')).output).toEqual({ label: 'third' });
    expect(prompts).toHaveLength(3);
  });

  it('asks again when the kept answer no longer fits the schema', async () => {
    const cache = tempCache();
    cache.set(
      { model: 'scripted', agent: 'triage', system: 'Label it.', prompt: 'a failure' },
      { verdict: 1 },
    );
    const { choice, prompts } = scripted(cache, ['fresh']);
    expect((await ask(choice, 'a failure')).output).toEqual({ label: 'fresh' });
    expect(prompts).toHaveLength(1);
  });

  it('keys on every part of the request', () => {
    const key = { model: 'm', agent: 'a', system: 's', prompt: 'p' };
    const keys = new Set(
      [
        key,
        { ...key, model: 'm2' },
        { ...key, agent: 'a2' },
        { ...key, system: 's2' },
        { ...key, prompt: 'p2' },
      ].map(answerKey),
    );
    expect(keys.size).toBe(5);
  });

  it('is on only when AGENT_ANSWER_CACHE is set and a model is chosen', () => {
    const env = {
      AI_ENABLED: true,
      AGENT_PROVIDER: 'ollama',
      OLLAMA_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'qwen2.5-coder:7b',
    };
    const asChoice = (e: object) => chooseModel(e as Parameters<typeof chooseModel>[0]);
    expect(asChoice(env).cache).toBeUndefined();
    expect(asChoice({ ...env, AGENT_ANSWER_CACHE: '.aiqa/answers' }).cache?.dir).toBe('.aiqa/answers');
    expect(
      asChoice({ ...env, AGENT_PROVIDER: 'off', AGENT_ANSWER_CACHE: '.aiqa/answers' }).cache,
    ).toBeUndefined();
  });
});
