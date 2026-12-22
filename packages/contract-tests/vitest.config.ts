// Vitest configuration for the contract tests: the order service's modules resolved to their
// source.
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const service = (file: string) => path.resolve(__dirname, '../../apps/order-service/src', file);

export default defineConfig({
  resolve: {
    alias: {
      '@aiqa/order-service/config': service('config.ts'),
      '@aiqa/order-service/events': service('events.ts'),
      '@aiqa/order-service/api': service('api.ts'),
      '@aiqa/order-service/asyncapi': service('asyncapi.ts'),
      '@aiqa/data-framework/auth': path.resolve(__dirname, '../data-framework/src/auth.ts'),
    },
  },
  test: {
    environment: 'node',
    // Allure results for the merged report of every suite (pnpm report:allure), beside the usual output.
    reporters: ['default', ['allure-vitest/reporter', { resultsDir: 'allure-results' }]],
    // Pact's core reports anonymous usage statistics unless told not to.
    env: { PACT_DO_NOT_TRACK: 'true' },
    projects: [
      {
        extends: true,
        test: {
          name: 'consumer',
          include: ['tests/consumer/**/*.test.ts'],
          // Start from empty pact files, so an interaction a consumer no longer has cannot linger.
          globalSetup: [path.resolve(__dirname, 'tests/consumer/clean-pacts.ts')],
        },
      },
      {
        extends: true,
        // The consumers' pacts against the service's OpenAPI and AsyncAPI documents: no service needed,
        // but the pacts must be written first (the consumer project).
        test: { name: 'bidirectional', include: ['tests/bidirectional/**/*.test.ts'] },
      },
      {
        extends: true,
        // The storefront client against a Prism mock of the OpenAPI document (PRISM_URL); skipped without.
        test: { name: 'mock', include: ['tests/mock/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'provider',
          include: ['tests/provider/**/*.test.ts'],
          testTimeout: 180_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
