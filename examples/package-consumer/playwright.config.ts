import { defineConfig, devices } from '@playwright/test';
import { resolveTarget } from '@logeshlodi/shared';

// The same public demo targets the platform's own suites use, from the published @logeshlodi/shared.
export default defineConfig({
  testDir: 'tests',
  // The framework's page objects find SauceDemo's elements by its data-test attribute.
  use: { testIdAttribute: 'data-test' },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  projects: [
    {
      name: 'ui',
      testMatch: /ui\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: resolveTarget('saucedemo').baseUrl },
    },
    { name: 'api', testMatch: /api\.spec\.ts/, use: { baseURL: resolveTarget('restfulBooker').baseUrl } },
  ],
});
