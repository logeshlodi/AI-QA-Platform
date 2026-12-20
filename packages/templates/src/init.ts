import { createRequire } from 'node:module';
import { DEFAULT_API_URL, DEFAULT_UI_URL, renderProject, type ProjectFile, type ProjectKind } from './index';

/**
 * `aiqa init`: the answers to a few questions (what is tested, where, which CI system runs it, and
 * whether the platform's agents should read its results), turned into an `aiqa new project` template
 * with a pipeline file. Every answer is a flag too, so a pipeline can scaffold without a terminal.
 */
export type InitType = 'web' | 'api' | 'mobile' | 'mixed';
export const INIT_TYPES: readonly InitType[] = ['web', 'api', 'mobile', 'mixed'];
export type CiSystem = 'github' | 'gitlab' | 'azure' | 'jenkins' | 'none';
export const CI_SYSTEMS: readonly CiSystem[] = ['github', 'gitlab', 'azure', 'jenkins', 'none'];

export interface InitAnswers {
  name: string;
  type: InitType;
  /** Where the UI tests point by default (web, mobile, mixed). */
  uiUrl?: string;
  /** Where the API tests point by default (api, mixed). */
  apiUrl?: string;
  ci: CiSystem;
  /** Playwright's JSON report and the product name, so the platform's agents and run history can read the runs. */
  agents: boolean;
  date?: Date;
}

/** What each type scaffolds: mobile is the UI suite on an emulated phone (mobile web), not a native app. */
const KIND: Record<InitType, ProjectKind> = { web: 'ui', api: 'api', mobile: 'ui', mixed: 'both' };

/** Whether a phone project runs the UI suite: alone (mobile) or beside desktop (mixed). */
const PHONE: Partial<Record<InitType, 'only' | 'also'>> = { mobile: 'only', mixed: 'also' };

export const needsUiUrl = (type: InitType) => type !== 'api';
export const needsApiUrl = (type: InitType) => type === 'api' || type === 'mixed';

/** An http or https address, or the reason it is not one. */
export function urlProblem(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:')
      return 'it must start with https:// or http://';
    if (url.username || url.password) return 'it must not hold a user name or password';
    return undefined;
  } catch {
    return 'it is not a web address, e.g. https://shop.example.com';
  }
}

const requireHere = createRequire(__filename);
const playwrightVersion = () => (requireHere('@playwright/test/package.json') as { version: string }).version;

function pipeline(answers: InitAnswers): ProjectFile | undefined {
  const product = answers.agents ? answers.name : undefined;
  const install = [
    'npm install --no-audit --no-fund',
    'npx playwright install --with-deps chromium',
    'npm run typecheck',
    'npm test',
  ];
  switch (answers.ci) {
    case 'github':
      return {
        path: '.github/workflows/tests.yml',
        content: `name: tests

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
${product ? `    env:\n      AIQA_PRODUCT: ${product}\n` : ''}    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
${install.map((c) => `      - run: ${c}`).join('\n')}
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: playwright-report
          path: playwright-report
          retention-days: 7
`,
      };
    case 'gitlab':
      return {
        path: '.gitlab-ci.yml',
        content: `# Playwright's own image has the browsers and their libraries, so no install step is needed for them.
test:
  image: mcr.microsoft.com/playwright:v${playwrightVersion()}-noble
${product ? `  variables:\n    AIQA_PRODUCT: ${product}\n` : ''}  script:
    - npm install --no-audit --no-fund
    - npm run typecheck
    - npm test
  artifacts:
    when: always
    expire_in: 7 days
    paths:
      - playwright-report/
`,
      };
    case 'azure':
      return {
        path: 'azure-pipelines.yml',
        content: `trigger:
  branches:
    include: [main]

pool:
  vmImage: ubuntu-latest
${product ? `\nvariables:\n  AIQA_PRODUCT: ${product}\n` : ''}
steps:
  - task: NodeTool@0
    inputs:
      versionSpec: '24.x'
${install.map((c) => `  - script: ${c}\n    displayName: ${c}`).join('\n')}
  - task: PublishPipelineArtifact@1
    condition: always()
    inputs:
      targetPath: playwright-report
      artifact: playwright-report
`,
      };
    case 'jenkins':
      return {
        path: 'Jenkinsfile',
        content: `// Runs in Playwright's own image, which has the browsers and their libraries.
pipeline {
  agent {
    docker { image 'mcr.microsoft.com/playwright:v${playwrightVersion()}-noble' }
  }
${product ? `  environment {\n    AIQA_PRODUCT = '${product}'\n  }\n` : ''}  stages {
    stage('Install') {
      steps { sh 'npm install --no-audit --no-fund' }
    }
    stage('Test') {
      steps {
        sh 'npm run typecheck'
        sh 'npm test'
      }
    }
  }
  post {
    always { archiveArtifacts artifacts: 'playwright-report/**', allowEmptyArchive: true }
  }
}
`,
      };
    case 'none':
      return undefined;
  }
}

const TYPE_LINE: Record<InitType, string> = {
  web: 'a web app, on desktop Chrome',
  api: 'an API',
  mobile:
    "a web app on an emulated phone (Pixel 7 in Chromium); native apps use the platform's mobile framework",
  mixed: 'a web app on desktop and on an emulated phone, and an API',
};

const CI_LINE: Record<CiSystem, string> = {
  github:
    'GitHub Actions runs them on every push to main and every pull request (`.github/workflows/tests.yml`).',
  gitlab: "GitLab CI runs them in Playwright's own image (`.gitlab-ci.yml`).",
  azure: 'Azure Pipelines runs them on every push to main (`azure-pipelines.yml`).',
  jenkins: "Jenkins runs them in Playwright's own image (`Jenkinsfile`).",
  none: 'No pipeline file was added; `aiqa init --ci github` (or gitlab, azure, jenkins) writes one.',
};

function initNotes(answers: InitAnswers): string {
  const lines = [
    '',
    '## Set up by `aiqa init`',
    '',
    `- What is tested: ${TYPE_LINE[answers.type]}.`,
    needsUiUrl(answers.type)
      ? `- UI tests point at ${answers.uiUrl ?? DEFAULT_UI_URL} (or \`UI_BASE_URL\`).`
      : '',
    needsApiUrl(answers.type)
      ? `- API tests point at ${answers.apiUrl ?? DEFAULT_API_URL} (or \`API_BASE_URL\`).`
      : '',
    `- ${CI_LINE[answers.ci]}`,
    '',
    "The starter specs are written for the demo sites (SauceDemo and Restful-Booker). Pointed at your own app, keep the page-object and fixture layout and replace the specs' steps with yours.",
  ];
  if (answers.agents)
    lines.push(
      '',
      "## The platform's agents",
      '',
      `Each run also writes Playwright's JSON report to \`test-results/results.json\`, and the pipeline sets \`AIQA_PRODUCT=${answers.name}\`. From an AI-QA-Platform checkout:`,
      '',
      '```bash',
      '# Send the results to a test-management tool (a dry run unless --send):',
      'pnpm aiqa results publish --to testrail --report <this folder>/test-results/results.json',
      '# Once its runs are recorded in the run history:',
      `pnpm aiqa --product ${answers.name} history`,
      '```',
      '',
      `To record its runs in the platform's run history (and so for triage, flaky and release checks, and the \`/products\` page), add the history reporter from the platform's packages, as \`docs/releasing.md\` there describes; \`AIQA_PRODUCT\` keeps them apart from the platform's own runs. The agents use a model only when \`AI_ENABLED=true\` (see \`.env.example\`).`,
    );
  return lines.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n') + '\n';
}

/** The project `aiqa init` writes for these answers: the template, its pipeline file and its notes. */
export function renderInit(answers: InitAnswers): ProjectFile[] {
  // The product name in the run history allows 64 characters; npm allows more.
  if (answers.agents && answers.name.length > 64)
    throw new Error(
      `Project name "${answers.name}": with the agents on it is also the product name, so 64 characters at most.`,
    );
  for (const [label, value, needed] of [
    ['UI address', answers.uiUrl, needsUiUrl(answers.type)],
    ['API address', answers.apiUrl, needsApiUrl(answers.type)],
  ] as const) {
    const problem = needed && value !== undefined ? urlProblem(value) : undefined;
    if (problem) throw new Error(`${label} "${value}": ${problem}.`);
  }
  const files = renderProject(
    { name: answers.name, kind: KIND[answers.type], date: answers.date },
    {
      mobile: PHONE[answers.type],
      uiBaseUrl: needsUiUrl(answers.type) ? answers.uiUrl : undefined,
      apiBaseUrl: needsApiUrl(answers.type) ? answers.apiUrl : undefined,
      jsonReport: answers.agents,
    },
  ).map((f) => (f.path === 'README.md' ? { ...f, content: f.content + initNotes(answers) } : f));
  const ci = pipeline(answers);
  if (ci) files.push(ci);
  if (answers.agents)
    files.push({
      path: '.env.example',
      content: `# Read by AI-QA-Platform's tools when they look at this project's runs. Copy to .env to use.
AIQA_PRODUCT=${answers.name}
# The agents use a model only when this is true; Ollama runs it on your own machine.
AI_ENABLED=false
OLLAMA_URL=http://127.0.0.1:11434
`,
    });
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}
