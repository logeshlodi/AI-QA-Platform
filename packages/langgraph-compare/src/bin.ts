// `pnpm agents:compare`: our runtime against LangGraph.js on the failure-to-bug tasks.
//   pnpm agents:compare            the oracle model: same answers for both, so only the runtimes differ
//   pnpm agents:compare --model    the model from .env (AI_ENABLED or AGENT_PROVIDER), on the laptop
// Read .env before anything else looks at process.env.
import './load-env-file';
import { chooseModel } from '@aiqa/ai-agents';
import { loadEnv } from '@aiqa/shared';
import { compareRuntimes, formatComparison } from './compare';
import { oracleModel } from './oracle';

async function main(): Promise<void> {
  const useModel = process.argv.includes('--model');
  // No answer cache: the second runtime would read the first one's answers and look free.
  const chosen = useModel ? chooseModel(loadEnv()) : undefined;
  const real = chosen ? { model: chosen.model, label: chosen.label } : undefined;
  if (useModel && !real?.model)
    throw new Error('--model needs a model: set AI_ENABLED=true or AGENT_PROVIDER (see .env.example).');
  const label = real?.label ?? 'oracle (scripted right answers)';
  console.log(`Comparing the two runtimes on ${label}…`);
  const comparison = await compareRuntimes((task) => real ?? oracleModel(task));
  console.log(formatComparison(comparison, label));
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
