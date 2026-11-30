import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

/**
 * The unit tests Stryker runs against each mutant (stryker.config.mjs): only the suites that cover
 * the mutated code, so a mutation run takes minutes, not an hour.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: [
        'packages/self-healing-engine/tests/**/*.test.ts',
        'packages/ai-agents/tests/triage.test.ts',
        'packages/ai-agents/tests/triage-rules.test.ts',
      ],
    },
  }),
  false,
);
