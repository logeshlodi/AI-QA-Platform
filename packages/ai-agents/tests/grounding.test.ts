// Unit tests for grounding: finding names in an answer that are not on the page, and counting them
// across runs.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  askModel,
  describeUngrounded,
  findUngrounded,
  formatTally,
  MemoryRunLog,
  runAgent,
  tallyUngrounded,
  textsOf,
  type AgentRunRecord,
} from '../src';
import { scriptedModel } from './mock';

const PAGE = `- button "Add to cart"
- link "Sauce Labs Backpack"
- text "$29.99"
- textbox "First Name" [data-test="firstName"]`;

describe('findUngrounded', () => {
  it('finds nothing when every name, number and selector is in the input', () => {
    const answer = {
      steps: [
        "Click 'Add to cart' on the Sauce Labs Backpack",
        'Check the price is 29.99',
        "await page.getByRole('button', { name: 'Add to cart' }).click()",
        'Fill [data-test="firstName"]',
      ],
    };
    expect(findUngrounded(answer, [PAGE])).toEqual({ count: 0, numbers: [], names: [], selectors: [] });
  });

  it('names each kind of value the input does not hold', () => {
    const answer = {
      summary: 'Click "Checkout now", then expect 47 items',
      code: "await page.getByRole('button', { name: 'Pay now' }).click(); page.locator('[data-test=\"zip\"]')",
    };
    const u = findUngrounded(answer, [PAGE]);
    expect(u.numbers).toEqual(['47']);
    expect(u.names).toEqual(['Checkout now']);
    expect(u.selectors).toEqual(['Pay now', 'zip']);
    expect(u.count).toBe(4);
    expect(describeUngrounded(u)).toBe(
      "4 ungrounded: numbers 47; names 'Checkout now'; selectors 'Pay now', 'zip'",
    );
  });

  it('allows small numbers and reads names without caring about case', () => {
    const answer = { steps: ['Step 3: click "add to CART"', 'Wait 10 seconds'] };
    expect(findUngrounded(answer, [PAGE]).count).toBe(0);
  });

  it('does not read apostrophes as quotes, and skips roles in a locator', () => {
    const answer = { note: "The page doesn't show the cart's total. getByRole('link')" };
    expect(findUngrounded(answer, [PAGE]).count).toBe(0);
  });

  it('checks the text the answer wrote, not its keys or its plain numbers', () => {
    expect(textsOf({ score: 97, label: 'test', nested: [{ why: 'x' }] })).toEqual(['test', 'x']);
    expect(findUngrounded({ score: 97, label: 'flaky' }, ['nothing here']).count).toBe(0);
  });
});

describe('runAgent and askModel', () => {
  const schema = z.object({ summary: z.string() });

  it('record what the answer holds that the prompt does not', async () => {
    const script = scriptedModel([{ answer: { summary: 'Run 812 had 47 failures in "Checkout"' } }]);
    const run = await runAgent({
      agent: 't',
      model: script.model,
      modelLabel: 'ollama:qwen3:8b',
      system: 'Summarise the run.',
      prompt: 'Run 812: 3 failures.',
      tools: [],
      output: schema,
    });
    expect(run.ungrounded).toMatchObject({ count: 2, numbers: ['47'], names: ['Checkout'] });
  });

  it('count a tool result as input', async () => {
    const script = scriptedModel([{ call: 'facts' }, { answer: { summary: '47 failures' } }]);
    const run = await runAgent({
      agent: 't',
      model: script.model,
      modelLabel: 'ollama:qwen3:8b',
      system: 's',
      prompt: 'p',
      tools: [
        {
          name: 'facts',
          description: 'run facts',
          kind: 'read',
          input: z.object({}),
          run: async () => ({ failed: 47 }),
        },
      ],
      output: schema,
    });
    expect(run.ungrounded).toBeUndefined();
  });

  it('leave the check out when the agent turns it off, and log what askModel found', async () => {
    const log = new MemoryRunLog();
    const script = scriptedModel([{ answer: { summary: '47 failures' } }]);
    const model = { model: script.model, label: 'ollama:qwen3:8b' };
    await askModel('t', { system: 's', prompt: 'p', output: schema, logInput: {} }, { model, log });
    await askModel(
      'data',
      { system: 's', prompt: 'p', output: schema, logInput: {}, grounding: false },
      { model, log },
    );
    const [data, first] = log.read(2);
    expect(first!.ungrounded).toMatchObject({ count: 1, numbers: ['47'] });
    expect(data!.ungrounded).toBeUndefined();
  });
});

describe('tallyUngrounded', () => {
  it('counts model answers and what they held, and passes every record on', () => {
    const inner = new MemoryRunLog();
    const { log, tally } = tallyUngrounded<AgentRunRecord>(inner);
    const base = {
      id: 'x',
      agent: 'a',
      startedAt: '',
      durationMs: 0,
      model: 'm',
      input: {},
      output: {},
      toolCalls: [],
    };
    log.write({
      ...base,
      source: 'model',
      ungrounded: { count: 2, numbers: ['47', '9.5'], names: [], selectors: [] },
    });
    log.write({ ...base, source: 'model' });
    log.write({ ...base, source: 'rules' });
    expect(tally).toEqual({ answers: 2, ungrounded: 2, withUngrounded: 1 });
    expect(inner.read(10)).toHaveLength(3);
    expect(formatTally(tally)).toBe(
      'hallucination check: 1 of 2 model answers held 2 value(s) not in their input (names, numbers, selectors; see aiqa agents log)',
    );
    expect(formatTally({ answers: 3, ungrounded: 0, withUngrounded: 0 })).toBe(
      'hallucination check: all 3 model answers grounded in their input',
    );
  });
});
