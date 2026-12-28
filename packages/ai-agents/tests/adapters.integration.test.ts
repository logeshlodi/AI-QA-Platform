// Integration tests (docs/testing-pyramid.md): the model adapters over real HTTP, against a local
// server that speaks the Ollama and OpenAI-compatible protocols. No mocks between the agent and the
// socket: the AI SDK provider, its request, the JSON on the wire, the structured-output parsing and
// the zod contract all run as they do with a real model.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { OllamaProvider } from '@aiqa/ai-engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { askModel, chooseModel, MemoryRunLog, triageOutputSchema } from '../src';

const ANSWER = {
  label: 'test',
  confidence: 'high',
  reason: 'A locator timed out after a redesign.',
  evidence: ['waiting for getByRole'],
};

let server: http.Server;
let base = '';
const seen: { path: string; body: Record<string, unknown> }[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      seen.push({ path: req.url ?? '', body });
      const json = (status: number, value: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(value));
      };
      if (req.url === '/v1/chat/completions')
        return json(200, {
          id: 'chatcmpl-1',
          object: 'chat.completion',
          created: 1,
          model: body.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: JSON.stringify(ANSWER) },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
        });
      if (req.url === '/api/chat')
        return json(200, {
          model: body.model,
          created_at: new Date().toISOString(),
          message: { role: 'assistant', content: JSON.stringify(ANSWER) },
          done: true,
          done_reason: 'stop',
          prompt_eval_count: 120,
          eval_count: 30,
        });
      if (req.url === '/api/tags') return json(200, { models: [{ name: 'qwen2.5-coder:7b' }] });
      if (req.url === '/api/generate') return json(200, { response: '{"category":"test"}', done: true });
      json(404, { error: 'not found' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const env = (over: Record<string, unknown>) =>
  ({
    AI_ENABLED: false,
    OLLAMA_URL: base,
    OLLAMA_MODEL: 'qwen2.5-coder:7b',
    AGENT_PROVIDER: 'off',
    ...over,
  }) as Parameters<typeof chooseModel>[0];

const ask = (model: ReturnType<typeof chooseModel>, log = new MemoryRunLog()) =>
  askModel(
    'triage',
    {
      system: 'Triage the failure.',
      prompt: 'locator.click: Timeout',
      output: triageOutputSchema,
      logInput: { test: 't1' },
    },
    { model, log, timeoutMs: 10_000 },
  );

describe('model adapters over HTTP', () => {
  it('OpenAI-compatible: sends the schema as structured output, parses the answer, logs tokens', async () => {
    const log = new MemoryRunLog();
    const result = await ask(
      chooseModel(
        env({
          AGENT_PROVIDER: 'openai-compatible',
          AGENT_BASE_URL: `${base}/v1`,
          AGENT_MODEL: 'test-model',
          AGENT_API_KEY: 'k',
        }),
      ),
      log,
    );
    expect(result).toEqual({ output: ANSWER });
    const request = seen.findLast((s) => s.path === '/v1/chat/completions')!.body;
    expect(request.model).toBe('test-model');
    expect(JSON.stringify(request.response_format)).toContain('"label"');
    expect(log.records.at(-1)).toMatchObject({
      agent: 'triage',
      source: 'model',
      tokens: { input: 120, output: 30 },
    });
  });

  it('Ollama (AI SDK provider): /api/chat, answer parsed against the contract', async () => {
    const result = await ask(chooseModel(env({ AGENT_PROVIDER: 'ollama', AGENT_CONTEXT_TOKENS: 8192 })));
    expect(result).toEqual({ output: ANSWER });
    const request = seen.findLast((s) => s.path === '/api/chat')!.body;
    expect(request.model).toBe('qwen2.5-coder:7b');
    // Without this Ollama cuts the start of a prompt over 4096 tokens and says nothing.
    expect(request.options).toMatchObject({ num_ctx: 8192 });
  });

  it('an answer that breaks the contract is refused with a reason, not passed on', async () => {
    const broken = { ...ANSWER, label: 'cosmic rays' };
    const original = ANSWER.label;
    Object.assign(ANSWER, broken);
    try {
      const result = await ask(chooseModel(env({ AGENT_PROVIDER: 'ollama' })));
      expect(result.output).toBeUndefined();
      expect(result.reason).toBeTruthy();
    } finally {
      ANSWER.label = original;
    }
  });

  it("the AI engine's own Ollama adapter: availability from /api/tags, completion from /api/generate", async () => {
    const provider = new OllamaProvider({ baseUrl: base, model: 'qwen2.5-coder:7b' });
    expect(await provider.isAvailable()).toBe(true);
    expect(await new OllamaProvider({ baseUrl: base, model: 'llama3' }).isAvailable()).toBe(false);
    expect(await provider.complete({ system: 's', prompt: 'p', json: true })).toBe('{"category":"test"}');
    expect(seen.findLast((s) => s.path === '/api/generate')!.body).toMatchObject({
      stream: false,
      format: 'json',
      options: { temperature: 0 },
    });
  });
});
