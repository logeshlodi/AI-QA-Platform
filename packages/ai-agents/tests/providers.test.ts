import { streamText } from 'ai';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { askModel } from '../src/agent-call';
import { isHostedModel } from '../src/guardrails';
import { MemoryRunLog } from '../src/log';
import { chooseModel, type AgentModelEnv } from '../src/model';
import { HOSTED_PROVIDERS, hostedFetch, type HostedProvider } from '../src/providers/hosted';
import { callCost, PRICE_LIST, PRICE_LIST_AS_OF, priceOf } from '../src/providers/prices';

// Hosted providers against answers in each vendor's documented shape (CI never calls a vendor).
// Every key below is a made-up test value.

interface Fixture {
  model: string;
  response: unknown;
  stream: unknown[];
}
const fixture = (p: HostedProvider) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'providers', `${p}.json`), 'utf8')) as Fixture;

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** A vendor that answers from the fixture, after answering `before` with each status first. */
function vendor(p: HostedProvider, before: number[] = []) {
  const sent: Sent[] = [];
  const queue = [...before];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    sent.push({ url: String(input), headers, body });
    const status = queue.shift();
    if (status)
      return new Response(JSON.stringify({ error: { message: 'slow down' } }), {
        status,
        headers: { 'content-type': 'application/json', 'retry-after-ms': '5' },
      });
    const f = fixture(p);
    if (body.stream)
      return new Response(
        `${f.stream.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`,
        {
          headers: { 'content-type': 'text/event-stream' },
        },
      );
    return new Response(JSON.stringify(f.response), { headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { fetch: fakeFetch, sent };
}

const ENV: Record<HostedProvider, Partial<AgentModelEnv>> = {
  openai: { OPENAI_API_KEY: 'test-openai-key' },
  'azure-openai': {
    AZURE_OPENAI_API_KEY: 'test-azure-key',
    AZURE_OPENAI_ENDPOINT: 'https://qa-res.openai.azure.com/',
  },
  anthropic: { ANTHROPIC_API_KEY: 'test-anthropic-key' },
  gemini: { GEMINI_API_KEY: 'test-gemini-key' },
  openrouter: { OPENROUTER_API_KEY: 'test-openrouter-key' },
  groq: { GROQ_API_KEY: 'test-groq-key' },
  huggingface: { HF_TOKEN: 'test-hf-token' },
  deepseek: { DEEPSEEK_API_KEY: 'test-deepseek-key' },
  qwen: {
    DASHSCOPE_API_KEY: 'test-dashscope-key',
    DASHSCOPE_BASE_URL: 'https://ws-test.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1',
  },
};

const URLS: Record<HostedProvider, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  'azure-openai': 'https://qa-res.openai.azure.com/openai/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
  deepseek: 'https://api.deepseek.com/chat/completions',
  qwen: 'https://ws-test.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
};

const env = (p: HostedProvider, extra: Partial<AgentModelEnv> = {}): AgentModelEnv => ({
  AI_ENABLED: false,
  OLLAMA_URL: 'http://127.0.0.1:11434',
  OLLAMA_MODEL: 'qwen2.5-coder:7b',
  AGENT_PROVIDER: p,
  AGENT_MODEL: fixture(p).model,
  AGENT_REQUEST_TIMEOUT_MS: 5_000,
  ...ENV[p],
  ...extra,
});

const answer = z.object({ label: z.string(), reason: z.string() });

describe.each(HOSTED_PROVIDERS)('hosted provider %s', (p) => {
  it('sends a structured-output request to its API and logs tokens and cost', async () => {
    const api = vendor(p);
    const model = chooseModel(env(p), { fetch: api.fetch });
    expect(model.label).toBe(`${p}:${fixture(p).model}`);
    const log = new MemoryRunLog();
    const { output } = await askModel(
      'triage',
      {
        system: 'Label the failure.',
        prompt: 'The cart badge shows 0. Reported by jane.doe@example.com.',
        output: answer,
        logInput: {},
      },
      { model, log },
    );
    expect(output).toEqual({
      label: 'product-bug',
      reason: 'The cart badge shows 0 after an item is added.',
    });
    const [sent] = api.sent;
    expect(sent!.url).toBe(URLS[p]);
    if (p === 'azure-openai') {
      expect(sent!.headers['api-key']).toBe('test-azure-key');
      expect(sent!.headers.authorization).toBeUndefined();
    } else expect(sent!.headers.authorization).toBe(`Bearer ${String(Object.values(ENV[p])[0])}`);
    if (p === 'deepseek' || p === 'qwen') {
      // JSON mode only: the schema goes in a system message, and the answer is checked against it.
      expect(sent!.body).toMatchObject({ model: fixture(p).model, response_format: { type: 'json_object' } });
      const messages = sent!.body.messages as { role: string; content: string }[];
      expect(messages.at(-1)).toMatchObject({ role: 'system' });
      expect(messages.at(-1)!.content).toContain('"label"');
    } else
      expect(sent!.body).toMatchObject({
        model: fixture(p).model,
        response_format: { type: 'json_schema', json_schema: { strict: true } },
      });
    // Anthropic refuses a temperature below 1 on its newer models: it is left out for it alone.
    if (p === 'anthropic') expect(sent!.body).not.toHaveProperty('temperature');
    else expect(sent!.body.temperature).toBe(0);
    // Personal data is masked before it leaves the machine.
    expect(JSON.stringify(sent!.body)).not.toContain('jane.doe@example.com');
    const record = log.read()[0]!;
    expect(record.tokens).toEqual({ input: 1200, output: 80 });
    const price = priceOf(model.label);
    if (price) expect(record.costUsd).toBe(callCost(model.label, { input: 1200, output: 80 }));
  });

  it('retries a rate-limited request', async () => {
    const api = vendor(p, [429]);
    const { output, reason } = await askModel(
      'triage',
      { system: 's', prompt: 'p', output: answer, logInput: {} },
      { model: chooseModel(env(p), { fetch: api.fetch }) },
    );
    expect(reason).toBeUndefined();
    expect(output?.label).toBe('product-bug');
    expect(api.sent).toHaveLength(2);
  });

  it('streams an answer', async () => {
    const api = vendor(p);
    const result = streamText({
      model: chooseModel(env(p), { fetch: api.fetch }).model!,
      prompt: 'Say what failed.',
    });
    let text = '';
    for await (const part of result.textStream) text += part;
    expect(text).toBe('The cart badge is wrong.');
    expect((await result.usage).inputTokens).toBe(40);
    expect(api.sent[0]!.body.stream).toBe(true);
  });

  it('is never chosen without its key, and names the setting', () => {
    const keyless = Object.fromEntries(Object.keys(ENV[p]).map((k) => [k, undefined]));
    expect(() => chooseModel(env(p, keyless))).toThrow(/needs [A-Z_]+ in \.env/);
    expect(() => chooseModel(env(p, { AGENT_MODEL: undefined }))).toThrow(/needs AGENT_MODEL/);
  });
});

describe('hosted providers', () => {
  it('stay off unless named: auto is Ollama or rules only', () => {
    const base = env('openai');
    expect(chooseModel({ ...base, AGENT_PROVIDER: 'auto' }).label).toBe('off');
    expect(chooseModel({ ...base, AGENT_PROVIDER: 'auto', AI_ENABLED: true }).label).toBe(
      'ollama:gpt-6-luna',
    );
  });

  it('count as hosted, so the guardrails mask personal data', () => {
    for (const p of HOSTED_PROVIDERS) expect(isHostedModel(`${p}:m`)).toBe(true);
    expect(isHostedModel('ollama:qwen3:8b')).toBe(false);
  });

  it('cut off a request that takes longer than its limit', async () => {
    const never = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
      )) as typeof fetch;
    const started = Date.now();
    await expect(
      hostedFetch({ timeoutMs: 30, fetch: never })('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        body: '{}',
      }),
    ).rejects.toThrow(/timed out|abort/i);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('price each call from the dated list, or from AGENT_PRICE_PER_MTOK', () => {
    expect(PRICE_LIST_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const price of Object.values(PRICE_LIST)) expect(price.output).toBeGreaterThanOrEqual(price.input);
    expect(callCost('anthropic:claude-haiku-5-5', { input: 1_000_000, output: 1_000_000 })).toBe(0.6);
    expect(callCost('ollama:qwen3:8b', { input: 5000, output: 500 })).toBe(0);
    expect(callCost('azure-openai:qa-agents', { input: 1000, output: 1000 })).toBeUndefined();
    chooseModel(env('azure-openai', { AGENT_PRICE_PER_MTOK: '2.5,10' }), {
      fetch: vendor('azure-openai').fetch,
    });
    expect(callCost('azure-openai:qa-agents', { input: 1_000_000, output: 100_000 })).toBe(3.5);
  });
});
