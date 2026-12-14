/**
 * The tag taxonomy (docs/tags-and-traceability.md). Every tag a spec uses is one of these; a unit
 * test (scripts/tests/tags.test.ts) fails on any other, so a typo cannot create a tag nobody runs.
 *
 *   level   how much it matters and when it runs: @smoke every push, @critical before a release,
 *           @regression nightly
 *   team    who owns it and is told when it fails
 *   kind    what sort of check it is, for selective runs (pnpm test:ui -- --grep @a11y)
 */
export const TAGS = {
  level: {
    '@smoke': 'a minute or less, every push: is the system up and the main path open',
    '@critical': 'a broken business path; blocks a release',
    '@regression': 'the full behaviour, nightly',
  },
  team: {
    '@team-storefront': 'the shop journeys (SauceDemo, the demo sites)',
    '@team-orders': 'the order service: HTTP, gRPC, Kafka, databases',
    '@team-platform': 'the web app, agents, reports and CI',
    '@team-mobile': 'the Android apps',
  },
  kind: {
    '@journey': 'a user journey end to end',
    '@flow': 'a mobile flow',
    '@a11y': 'accessibility',
    '@visual': 'screenshot comparison',
    '@ux': 'responsive, keyboard, zoom, themes, locales',
    '@multi-user': 'two people at once, each in their own browser context',
    '@desktop': 'a desktop (Electron) app',
    '@extension': 'a browser extension',
    '@perf': 'browser performance',
    '@performance': 'mobile performance',
    '@security': 'security checks',
    '@contract': 'API contract',
    '@auth': 'authentication and authorisation',
    '@limits': 'request limits',
    '@http': 'the HTTP API',
    '@grpc': 'the gRPC API',
    '@graphql': 'the GraphQL API (queries, mutations, subscriptions)',
    '@kafka': 'Kafka',
    '@postgres': 'Postgres',
    '@mongodb': 'MongoDB',
    '@rabbitmq': 'RabbitMQ',
    '@email': 'mail the stack sends, caught and read in Mailpit',
    '@flags': 'feature flags and A/B variants',
    '@rag': 'retrieval over the knowledge index (search, cited answers)',
    '@healing': 'self-healing',
    '@ai': 'needs a model',
    '@exploratory': 'explores the app on its own instead of following a script',
    '@usability': "usability heuristics (Nielsen's ten)",
    '@lab': 'a teaching lab',
    '@matrix': 'the coverage matrix',
    '@execution': 'test-runner features',
    '@audit': 'audits (Lighthouse and the like)',
    '@web': 'the web app',
    '@mobile': 'mobile',
    '@android': 'Android',
    '@grid': 'also runs on a cloud device grid (no adb shell needed)',
    '@legacy': 'kept for comparison with an older approach',
    '@demo-failure': 'fails on purpose, for the report demo',
    '@quarantine': 'known flaky, held out of the blocking run',
    '@virtualisation': 'a stubbed third party (WireMock) stands in for a real one',
    '@resilience': 'behaviour while a dependency is slow, cut off or flapping (Toxiproxy)',
    '@observability': 'traces and metrics the service emits (Jaeger, Prometheus)',
    '@synthetic': 'a scheduled probe of a live journey with time budgets',
  },
} as const;

export type Tag = keyof (typeof TAGS)['level'] | keyof (typeof TAGS)['team'] | keyof (typeof TAGS)['kind'];

export const ALL_TAGS: ReadonlySet<string> = new Set(
  Object.values(TAGS).flatMap((group) => Object.keys(group)),
);

/** Tags not in the taxonomy. */
export const unknownTags = (tags: readonly string[]) => tags.filter((t) => !ALL_TAGS.has(t));

/**
 * The annotation that ties a test to a requirement in requirements.json; shows in the HTML report
 * and Allure, and `aiqa trace` lists the tests per requirement.
 *   test('...', { tag: ['@critical'], annotation: requirement('SHOP-3') }, async () => {})
 */
export const requirement = (...ids: string[]) => ids.map((id) => ({ type: 'requirement', description: id }));

export interface TaggedSource {
  file: string;
  source: string;
}

/** Tags and requirement ids a spec's source uses (in `tag:` options, --grep, and requirement(...)). */
export function scanSpec(source: string): { tags: string[]; requirements: string[] } {
  const tags = new Set<string>();
  for (const [, opt] of source.matchAll(/tag:\s*(\[[^[\]]*\]|'[^']*'|"[^"]*")/g))
    for (const [t] of opt!.matchAll(/@[a-z][a-z0-9-]*/g)) tags.add(t);
  const requirements = new Set<string>();
  for (const [, args] of source.matchAll(/requirement\(([^()]*)\)/g))
    for (const [, id] of args!.matchAll(/'([A-Z]+-\d+)'/g)) requirements.add(id!);
  return { tags: [...tags], requirements: [...requirements] };
}

/**
 * Requirement id -> the spec files that annotate it, for every requirement in the catalogue (an
 * empty list is an uncovered requirement).
 */
export function traceability(
  requirementIds: readonly string[],
  specs: readonly TaggedSource[],
): Map<string, string[]> {
  const out = new Map(requirementIds.map((id) => [id, [] as string[]]));
  for (const { file, source } of specs)
    for (const id of scanSpec(source).requirements) out.get(id)?.push(file);
  return out;
}
