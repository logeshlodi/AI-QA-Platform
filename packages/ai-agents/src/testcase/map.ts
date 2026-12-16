// Mapping a written test case onto this repository (Phase 11, Sprint A4): which demo site it tests,
// which page objects and flows already cover that site, and which existing specs look most like it.
// Rules only, so it runs with no model; the generator is then shown what was found as its examples.
import type { TestCase } from './schema';

/** A demo site from @aiqa/shared's target list, passed in so this package does not read it at run time. */
export interface TargetRef {
  name: string;
  baseUrl: string;
}

/** A fixture the specs get, the class behind it and its file, e.g. inventoryPage -> InventoryPage. */
export interface FixtureClass {
  fixture: string;
  className: string;
  /** The import path in the fixtures file, e.g. '../pages/saucedemo/inventory.page'. */
  importPath: string;
}

export interface PageObjectRef extends FixtureClass {
  /** The readonly locators and the methods a spec may call. */
  members: string[];
}

export interface SourceDoc {
  path: string;
  text: string;
}

export interface TestCaseMapping {
  target?: TargetRef;
  /** Why this target, or why none, in a sentence. */
  reason: string;
  pageObjects: PageObjectRef[];
  similar: { path: string; score: number }[];
  /**
   * True when the site has no page objects yet: the generator then needs the page's accessibility
   * tree to find locators, read live before generation.
   */
  needsSnapshot: boolean;
}

const words = (text: string): string[] => text.toLowerCase().match(/[a-z][a-z0-9]+/g) ?? [];

/** The site's own name in its address: "www.saucedemo.com" -> "saucedemo", "demo.playwright.dev" -> "playwright". */
function siteWord(baseUrl: string): string {
  const parts = new URL(baseUrl).hostname.split('.').filter((p) => p !== 'www');
  return (parts.length > 1 ? parts.at(-2)! : parts[0]!).toLowerCase();
}

/**
 * The demo site a test case tests: the one whose address the case names, else the one whose name or
 * site word the case mentions (title, preconditions, steps or tags). None when neither fits, because a
 * spec against a site nobody chose is worse than a question.
 */
export function pickTarget(
  tc: TestCase,
  targets: readonly TargetRef[],
): { target?: TargetRef; reason: string } {
  if (tc.url) {
    const url = new URL(tc.url);
    // The longest base address that the case's address starts with wins: demo.playwright.dev/todomvc
    // before demo.playwright.dev/api-mocking, whichever comes first in the list.
    const byUrl = targets
      .filter((t) => {
        const base = new URL(t.baseUrl);
        return base.hostname === url.hostname && url.pathname.startsWith(base.pathname.replace(/\/$/, ''));
      })
      .sort((a, b) => b.baseUrl.length - a.baseUrl.length)[0];
    if (byUrl) return { target: byUrl, reason: `The case opens ${tc.url}, which is ${byUrl.name}.` };
    return {
      reason: `The case opens ${tc.url}, which is not one of the demo sites this repository may test.`,
    };
  }
  const text = new Set(
    words([tc.title, ...tc.preconditions, ...tc.steps.map((s) => s.action), ...tc.tags].join(' ')),
  );
  const named = targets.filter((t) => text.has(t.name.toLowerCase()) || text.has(siteWord(t.baseUrl)));
  if (named.length === 1)
    return { target: named[0], reason: `The case mentions ${named[0]!.name} and names no address.` };
  if (named.length > 1)
    return {
      reason: `The case mentions more than one demo site (${named.map((t) => t.name).join(', ')}): add the page address to choose.`,
    };
  return { reason: 'The case names no page address and no demo site: add the address of the page it tests.' };
}

/**
 * The fixtures the specs get and the class each one builds, read from the fixtures file's
 * `name: async (…, use) => use(new ClassName(…))` lines and its imports.
 */
export function fixtureClasses(fixturesCode: string): FixtureClass[] {
  const imports = new Map<string, string>();
  for (const m of fixturesCode.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm)) {
    for (const name of m[1]!.split(',')) {
      // The local name is the last word: `Foo`, `type Foo` and `Foo as Bar` all end with it.
      // Splitting on single runs of spaces keeps this linear on any input.
      const local = name.trim().split(/\s+/).at(-1) ?? '';
      if (local) imports.set(local, m[2]!);
    }
  }
  const found: FixtureClass[] = [];
  for (const m of fixturesCode.matchAll(/^\s*(\w+):\s*async\s*\([^)]*\)\s*=>\s*use\(\s*new\s+(\w+)\(/gm)) {
    const importPath = imports.get(m[2]!);
    if (importPath) found.push({ fixture: m[1]!, className: m[2]!, importPath });
  }
  return found;
}

/**
 * What a spec may use on a page object: its readonly properties (the locators) and its methods,
 * private and protected ones left out.
 */
export function classMembers(code: string): string[] {
  const members = new Set<string>();
  for (const m of code.matchAll(/^\s+readonly\s+(\w+)\s*[:=]/gm)) members.add(m[1]!);
  for (const m of code.matchAll(/^\s+(?:async\s+)?(\w+)\s*\([^)]*\)\s*(?::[^{]+)?\{/gm)) {
    const name = m[1]!;
    if (!['constructor', 'if', 'for', 'while', 'switch', 'catch', 'function'].includes(name))
      members.add(name);
  }
  // Private and protected members are written with the keyword before the name, which the patterns
  // above do not match; a leading underscore is the other convention for "not for specs".
  return [...members].filter((m) => !m.startsWith('_'));
}

/**
 * Existing specs most like the test case, by the words they share (each distinct word once, so a
 * long spec does not win by length alone). Used as the generator's examples.
 */
export function rankSimilar(
  tc: TestCase,
  docs: readonly SourceDoc[],
  k = 3,
): { path: string; score: number }[] {
  const STOP = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'then',
    'test',
    'expect',
    'await',
    'async',
  ]);
  const want = new Set(
    words([tc.title, ...tc.steps.flatMap((s) => [s.action, ...s.expected]), ...tc.expected].join(' ')).filter(
      (w) => !STOP.has(w),
    ),
  );
  if (want.size === 0) return [];
  return docs
    .map((d) => {
      const have = new Set(words(d.text));
      let shared = 0;
      for (const w of want) if (have.has(w)) shared++;
      return { path: d.path, score: Math.round((shared / want.size) * 100) / 100 };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, k);
}

/** Everything the generator is told about where the test case fits, rules only. */
export function mapTestCase(
  tc: TestCase,
  input: {
    targets: readonly TargetRef[];
    /** Page objects and flows, each with the site folder it lives in ('saucedemo') or none for flows. */
    pageObjects: readonly (PageObjectRef & { site?: string })[];
    specs: readonly SourceDoc[];
  },
): TestCaseMapping {
  const { target, reason } = pickTarget(tc, input.targets);
  const site = target?.name.toLowerCase();
  const pages = target ? input.pageObjects.filter((p) => p.site === site) : [];
  // Flows build on the site's own pages, so they come along only when the site has page objects.
  const flows = pages.length
    ? input.pageObjects.filter((p) => !p.site && /\/flows\//.test(p.importPath))
    : [];
  return {
    target,
    reason,
    // Only the fields the mapping promises: a caller's extra fields (its site folder, its file) stay out.
    pageObjects: [...pages, ...flows].map((p) => ({
      fixture: p.fixture,
      className: p.className,
      importPath: p.importPath,
      members: p.members,
    })),
    similar: rankSimilar(tc, input.specs),
    needsSnapshot: Boolean(target) && pages.length === 0,
  };
}

/** The mapping as Markdown, shown back and kept with the evidence. */
export function formatMapping(m: TestCaseMapping): string {
  const target = m.target ? `${m.target.name} (${m.target.baseUrl})` : 'none';
  const out = [`Target: ${target}. ${m.reason}`];
  if (m.pageObjects.length)
    out.push(
      '',
      'Page objects and flows:',
      ...m.pageObjects.map((p) => `- ${p.fixture} (${p.className}): ${p.members.join(', ') || 'no members'}`),
    );
  else if (m.target)
    out.push('', 'No page objects cover this site yet: locators come from its accessibility tree.');
  if (m.similar.length)
    out.push(
      '',
      'Most similar specs:',
      ...m.similar.map((s) => `- ${s.path} (${Math.round(s.score * 100)}% of the words)`),
    );
  return out.join('\n');
}
