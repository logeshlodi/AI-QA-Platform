// What a model call costs (Phase 12, Sprint I6): a price list for the hosted models, kept in the
// repository with the day it was read, and the cost of each call from its tokens. A model that is
// not on the list has no cost unless AGENT_PRICE_PER_MTOK gives one; a local Ollama model costs 0.

/** USD per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
}

/** The day the prices below were read from each vendor's pricing page. */
export const PRICE_LIST_AS_OF = '2026-12-20';

/**
 * Standard (not batch, not priority) rates for requests under each vendor's long-context threshold,
 * keyed by provider and model id as the run log labels them. Azure OpenAI deployments have their own
 * names and Azure's own rates: give those with AGENT_PRICE_PER_MTOK.
 */
export const PRICE_LIST: Readonly<Record<string, ModelPrice>> = {
  // developers.openai.com/api/docs/pricing
  'openai:gpt-6.3-astra': { input: 8, output: 40 },
  'openai:gpt-6.2-sol': { input: 2, output: 10 },
  'openai:gpt-6.1-terra': { input: 1, output: 5 },
  'openai:gpt-6-luna': { input: 0.1, output: 0.5 },
  // platform.claude.com/docs/en/about-claude/pricing
  'anthropic:claude-fable-5-2': { input: 8, output: 40 },
  'anthropic:claude-opus-5-5': { input: 4, output: 20 },
  'anthropic:claude-sonnet-5-5': { input: 2, output: 10 },
  'anthropic:claude-haiku-5-5': { input: 0.1, output: 0.5 },
  // ai.google.dev/gemini-api/docs/pricing (paid tier)
  'gemini:gemini-4-carbon': { input: 4, output: 20 },
  'gemini:gemini-4-neon': { input: 3, output: 15 },
  'gemini:gemini-4-hydrogen': { input: 1.5, output: 7.5 },
  'gemini:gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
};

const overrides = new Map<string, ModelPrice>();

/** A price for one model label, from AGENT_PRICE_PER_MTOK ("2.5,10"); it wins over the list. */
export function setModelPrice(label: string, perMillion: string | ModelPrice): void {
  let price = perMillion;
  if (typeof perMillion === 'string') {
    const [input, output] = perMillion.split(',');
    price = { input: Number(input), output: Number(output) };
  }
  const { input, output } = price as ModelPrice;
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0)
    throw new RangeError(
      `A price is two numbers of USD per million tokens, not ${JSON.stringify(perMillion)}.`,
    );
  overrides.set(label, { input, output });
}

/** The price for a run log's model label; 0 for a local model, undefined when it is not known. */
export function priceOf(label: string): ModelPrice | undefined {
  if (label === 'off' || label.startsWith('ollama:')) return { input: 0, output: 0 };
  return overrides.get(label) ?? PRICE_LIST[label];
}

/** A call's cost in USD, rounded to a millionth of a dollar; undefined when the price is not known. */
export function callCost(label: string, tokens: { input: number; output: number }): number | undefined {
  const price = priceOf(label);
  if (!price) return undefined;
  const usd = (tokens.input * price.input + tokens.output * price.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
