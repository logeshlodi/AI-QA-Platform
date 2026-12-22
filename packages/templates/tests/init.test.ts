// Unit tests for the aiqa init templates: suites per project type, addresses, the pipeline file and
// the agents.
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CI_SYSTEMS, INIT_TYPES, renderInit, urlProblem, type InitAnswers } from '../src';

const base: InitAnswers = {
  name: 'shop-tests',
  type: 'web',
  ci: 'github',
  agents: false,
  date: new Date('2026-12-19'),
};
const files = (a: Partial<InitAnswers>) => renderInit({ ...base, ...a });
const file = (a: Partial<InitAnswers>, p: string) => files(a).find((f) => f.path === p)?.content;

describe('aiqa init templates', () => {
  it('each type scaffolds its suites: mobile is the UI suite on an emulated phone', () => {
    const config = (type: InitAnswers['type']) => file({ type }, 'playwright.config.ts')!;
    expect(config('web')).toContain("name: 'ui'");
    expect(config('web')).not.toContain("name: 'mobile'");
    expect(config('mobile')).toContain("devices['Pixel 7']");
    expect(config('mobile')).not.toContain("name: 'ui'");
    expect(config('api')).not.toContain('tests/ui');
    const mixed = config('mixed');
    for (const name of ['ui', 'mobile', 'api']) expect(mixed).toContain(`name: '${name}'`);
    expect(files({ type: 'api' }).some((f) => f.path.startsWith('tests/ui'))).toBe(false);
  });

  it('the addresses given become the defaults; the environment still wins', () => {
    const config = file(
      { type: 'mixed', uiUrl: 'https://shop.example.com', apiUrl: 'https://api.example.com' },
      'playwright.config.ts',
    )!;
    expect(config).toContain("process.env.UI_BASE_URL ?? 'https://shop.example.com'");
    expect(config).toContain("process.env.API_BASE_URL ?? 'https://api.example.com'");
    expect(() => files({ uiUrl: 'ftp://shop' })).toThrow('https:// or http://');
    expect(urlProblem('https://user:pw@shop.example.com')).toContain('user name or password');
    expect(urlProblem('shop.example.com')).toContain('not a web address');
  });

  it('writes one pipeline file for the CI system chosen, and none for none', () => {
    const paths = Object.fromEntries(
      CI_SYSTEMS.map((ci) => [
        ci,
        files({ ci })
          .map((f) => f.path)
          .filter((p) => /yml|Jenkinsfile/.test(p)),
      ]),
    );
    expect(paths).toEqual({
      github: ['.github/workflows/tests.yml'],
      gitlab: ['.gitlab-ci.yml'],
      azure: ['azure-pipelines.yml'],
      jenkins: ['Jenkinsfile'],
      none: [],
    });
    // The YAML pipelines parse, and each one runs the tests.
    for (const [ci, p] of [
      ['github', '.github/workflows/tests.yml'],
      ['gitlab', '.gitlab-ci.yml'],
      ['azure', 'azure-pipelines.yml'],
    ] as const) {
      const text = file({ ci, agents: true }, p)!;
      expect(() => parse(text)).not.toThrow();
      expect(text).toContain('npm test');
      expect(text).toContain('AIQA_PRODUCT: shop-tests');
    }
    const github = parse(file({ ci: 'github' }, '.github/workflows/tests.yml')!) as {
      permissions: unknown;
      jobs: { test: { env?: unknown } };
    };
    expect(github.permissions).toEqual({ contents: 'read' });
    expect(github.jobs.test.env).toBeUndefined();
    expect(file({ ci: 'jenkins', agents: true }, 'Jenkinsfile')).toContain("AIQA_PRODUCT = 'shop-tests'");
  });

  it('with the agents on, a JSON report, the product name and a .env.example with the model off', () => {
    expect(file({ agents: true }, 'playwright.config.ts')).toContain(
      "outputFile: 'test-results/results.json'",
    );
    expect(file({ agents: false }, 'playwright.config.ts')).not.toContain("'json'");
    expect(file({ agents: true }, '.env.example')).toContain('AI_ENABLED=false');
    expect(file({ agents: false }, '.env.example')).toBeUndefined();
    expect(file({ agents: true }, 'README.md')).toContain("## The platform's agents");
    expect(() => files({ agents: true, name: 'a'.repeat(65) })).toThrow('64 characters');
  });

  it('every type and CI system renders, and the README says what was chosen', () => {
    for (const type of INIT_TYPES)
      for (const ci of CI_SYSTEMS) {
        const readme = file({ type, ci }, 'README.md')!;
        expect(readme).toContain('## Set up by `aiqa init`');
        expect(readme.endsWith('\n')).toBe(true);
      }
  });
});
