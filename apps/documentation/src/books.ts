/**
 * The PDF books `pnpm docs:pdf` prints: each a cover, contents and a list of docs pages in reading
 * order, by their docs-site id (the path under docs/ without `.md`, a README as its folder, lower
 * case). The print page (src/pages/print/[book].astro) fails the build when an id has no page, so
 * a renamed chapter cannot drop out of a book unnoticed.
 */
export interface Book {
  /** The file name, `<slug>.pdf`, and the print page, /print/<slug>/. */
  slug: string;
  title: string;
  subtitle: string;
  pages: string[];
}

const chapters = (folder: string, names: string[]): string[] => names.map((n) => `learning/${folder}/${n}`);

const LEVEL_0 = chapters('level-0', [
  '01-software-and-testing',
  '02-manual-testing-basics',
  '03-sdlc-and-stlc',
  '04-writing-a-test-case',
  '05-bug-life-cycle',
  '06-computer-and-terminal',
  '07-git-and-github',
  '08-javascript-from-zero',
  '09-typescript-from-zero',
  '10-frameworks-and-concepts',
]);
const PLAYWRIGHT = chapters('courses/playwright', [
  '01-locators-actions-assertions',
  '02-the-runner',
  '03-fixtures-page-objects-auth',
  '04-debugging-and-reports',
  '05-the-network',
  '06-at-scale',
  '07-quality-checks',
  '08-architecture-mcp-healing',
  '09-interview',
]);
const TYPESCRIPT = chapters('courses/typescript', [
  '01-types-in-depth',
  '02-functions-objects-classes',
  '03-async-and-errors',
  '04-modules-generics-structure',
]);
const FRAMEWORK = chapters('courses/framework', [
  '01-design-start-up-fixtures',
  '02-reporting-ai-and-the-run',
]);
const CI_CD = chapters('courses/ci-cd', ['01-how-a-pipeline-runs', '02-four-ci-systems']);
const DOCKER = chapters('courses/docker', [
  '01-images-containers-dockerfiles',
  '02-compose-volumes-networks-registries',
]);
const KUBERNETES = chapters('courses/kubernetes', [
  '01-clusters-pods-services',
  '02-jobs-config-storage-playwright',
]);
const AI = chapters('courses/ai', [
  '01-models-prompts-embeddings',
  '02-rag-vector-stores-agents',
  '03-evaluation-guardrails-hallucination',
]);
const TESTING_TYPES = chapters('courses/testing-types', [
  '01-functional-levels',
  '02-performance-load-chaos',
  '03-accessibility-security-visual-mobile',
]);
const REPORTING = chapters('courses/reporting', ['01-test-reports', '02-logs-metrics-traces']);
const PATH = [
  'learning/03-framework-design',
  'learning/01-locators',
  'learning/02-playwright-features',
  'learning/04-api-testing',
  'learning/06-data-and-messaging',
  'learning/05-self-healing-and-ai',
  'learning/07-performance',
  'learning/08-contracts',
  'learning/09-security',
  'learning/10-ci-and-platform',
  'learning/11-test-agents',
  'learning/12-web-and-component-testing',
  'learning/13-testing-ai-features',
  'learning/14-rag-for-testers',
  'learning/15-agentic-ai-for-testers',
  'learning/16-integrations-and-delivery',
  'learning/17-showing-your-work',
];
const ARCHITECTURE = [
  'architecture',
  'architecture/framework',
  'architecture/ai-and-healing',
  'architecture/observability',
  'architecture/ci-cd',
  'architecture/mobile',
  'architecture/rag',
  'architecture/integrations',
];

export const BOOKS: Book[] = [
  {
    slug: 'architecture',
    title: 'AI-QA-Platform',
    subtitle:
      'Architecture: the framework, AI and self-healing, reporting, CI/CD, mobile, retrieval and integrations.',
    pages: ARCHITECTURE,
  },
  {
    slug: 'master-learning-guide',
    title: 'Master Learning Guide',
    subtitle:
      'The whole learning track: Level 0, every course, the learning path, the plan and the glossary.',
    pages: [
      'learning/start-here',
      'learning/60-day-plan',
      ...LEVEL_0,
      'learning/first-test-in-15-minutes',
      ...PLAYWRIGHT,
      ...TYPESCRIPT,
      ...FRAMEWORK,
      ...TESTING_TYPES,
      ...CI_CD,
      ...DOCKER,
      ...KUBERNETES,
      ...REPORTING,
      ...AI,
      ...PATH,
      'learning/revision',
      'learning/glossary',
    ],
  },
  {
    slug: 'interview-preparation',
    title: 'Interview Preparation',
    subtitle: 'The Playwright interview chapter and question bank, the revision pack, and showing your work.',
    pages: [
      'learning/courses/playwright/09-interview',
      'learning/revision',
      'learning/17-showing-your-work',
      'faq',
    ],
  },
  {
    slug: 'playwright-complete-guide',
    title: 'Playwright Complete Guide',
    subtitle:
      'From a first test to a framework: the Playwright course and the Playwright stops of the learning path.',
    pages: [
      'learning/first-test-in-15-minutes',
      ...PLAYWRIGHT,
      'learning/01-locators',
      'learning/02-playwright-features',
      'learning/03-framework-design',
      'learning/12-web-and-component-testing',
      'cheat-sheet',
    ],
  },
  {
    slug: 'typescript-complete-guide',
    title: 'TypeScript Complete Guide',
    subtitle: 'JavaScript and TypeScript from zero, then the TypeScript for QA course.',
    pages: [
      'learning/level-0/08-javascript-from-zero',
      'learning/level-0/09-typescript-from-zero',
      ...TYPESCRIPT,
    ],
  },
  {
    slug: 'kubernetes-complete-guide',
    title: 'Kubernetes Complete Guide',
    subtitle: 'Clusters, workloads, Jobs and storage, and how the test stack runs on Kubernetes here.',
    pages: [...KUBERNETES, 'learning/10-ci-and-platform', 'setup/kubernetes'],
  },
  {
    slug: 'docker-complete-guide',
    title: 'Docker Complete Guide',
    subtitle: 'Images, containers, Dockerfiles, Compose, volumes, networks and registries.',
    pages: [...DOCKER],
  },
  {
    slug: 'ai-qa-guide',
    title: 'AI QA Guide',
    subtitle: 'Language models, retrieval, agents, evaluation and guardrails, for testers.',
    pages: [
      ...AI,
      'learning/05-self-healing-and-ai',
      'learning/11-test-agents',
      'learning/13-testing-ai-features',
      'learning/14-rag-for-testers',
      'learning/15-agentic-ai-for-testers',
      'architecture/ai-and-healing',
      'architecture/rag',
    ],
  },
  { slug: 'level-0', title: 'Level 0', subtitle: 'Testing and programming from zero.', pages: LEVEL_0 },
  {
    slug: 'framework-course',
    title: 'The Framework',
    subtitle: 'How this repository’s Playwright framework works.',
    pages: FRAMEWORK,
  },
  {
    slug: 'testing-types',
    title: 'Testing Types',
    subtitle: 'Every kind of testing, and where this repository does it.',
    pages: TESTING_TYPES,
  },
  {
    slug: 'ci-cd',
    title: 'CI/CD',
    subtitle: 'How a pipeline runs, and four CI systems compared.',
    pages: CI_CD,
  },
  {
    slug: 'reporting-and-observability',
    title: 'Reporting and Observability',
    subtitle: 'Reports, evidence, trends, logs, metrics and traces.',
    pages: REPORTING,
  },
  {
    slug: 'learning-path',
    title: 'The Learning Path',
    subtitle: 'Nineteen stops through the repository, from a first spec to agents.',
    pages: PATH,
  },
];
