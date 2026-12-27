import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

/**
 * The unit tests Stryker runs against each mutant (stryker.config.mjs): only the suites that cover
 * the mutated code, so a mutation run takes minutes, not an hour.
 */
export default mergeConfig(
  // Without the base's projects: they name every unit test, and a merge would add this list to theirs.
  { ...base, test: { ...base.test, projects: undefined } },
  defineConfig({
    test: {
      // Set explicitly: Vitest's default adds its GitHub Actions reporter on CI, which wrote one job
      // summary per mutant run (699 on 30 Nov) above the score table.
      reporters: ['dot'],
      include: [
        'packages/self-healing-engine/tests/**/*.test.ts',
        'packages/ai-agents/tests/triage.test.ts',
        'packages/ai-agents/tests/triage-rules.test.ts',
        'packages/rag-engine/tests/**/*.test.ts',
      ],
    },
  }),
  false,
);
