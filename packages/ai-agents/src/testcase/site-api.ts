// What a generated spec may call on a demo site, in as few words as possible: each page object's
// locators and methods, read from its source. The model used to be shown whole files, thousands of
// tokens on every request; on 28 Dec 2026 that overflowed its window and cost it the instructions.
import type { SourceDoc } from './map';

/** Everything the step writer is told about the site under test. */
export interface SiteApi {
  /** One line per locator or method, grouped by the fixture or class it belongs to. */
  members: string;
  /** Locators the existing specs already use on this site, for a site without page objects. */
  locators: string[];
  /** The fixtures a spec may ask for by name, such as `inventoryPage`. */
  fixtures: string[];
  /** The demo users: what a test case calls them ("standard_user") and their name in the code. */
  users: Record<string, string>;
  /** The site's test id attribute, when it is not the framework's default. */
  testIdAttribute?: string;
}

const FIELD = /^ {2}readonly (\w+): (\w+);/;
const METHOD = /^ {2}(?:async )?(\w+)\(([^)]*)\): ([^{]+) \{/;
const DOC = /^ {2}\/\*\* (.+) \*\/$/;

/**
 * One class's public members as text: `title: Locator // Page title`. A locator's words come from
 * its `.describe()`, a method's from the one-line comment above it.
 */
export function classApi(name: string, code: string): string {
  const lines = code.split('\n');
  const members = lines.flatMap((line, i): string[] => {
    const field = FIELD.exec(line);
    if (field) {
      const words = new RegExp(`this\\.${field[1]} = .*\\.describe\\('([^']+)'\\)`).exec(code)?.[1];
      return [`  ${field[1]}: ${field[2]}${words ? ` // ${words}` : ''}`];
    }
    const method = METHOD.exec(line);
    if (!method || method[1] === 'constructor') return [];
    const doc = DOC.exec(lines[i - 1] ?? '')?.[1];
    return [`  ${method[1]}(${method[2]}): ${method[3]!.trim()}${doc ? ` // ${doc}` : ''}`];
  });
  // goto() is on the base class, so a page object's own file does not show it.
  if (/extends BasePage\b/.test(code)) members.unshift('  goto(): Promise<void> // Open this page');
  // The address lets a spec check which page is shown without guessing its name.
  const address = /readonly path = '([^']+)'/.exec(code)?.[1];
  return [`${name}${address ? `, at '${address}'` : ''}:`, ...members].join('\n');
}

/** The exported types and constant lists in a source file, passwords left out. */
export function dataTypes(code: string): string {
  const found = [
    ...code.matchAll(/^export type [^;]+;/gm),
    ...code.matchAll(/^export interface \w+ \{[\s\S]*?^\}/gm),
    ...code.matchAll(/^export const \w+ = \{[\s\S]*?^\} as const;/gm),
  ];
  return found
    .sort((a, b) => a.index - b.index)
    .map((m) => m[0].replace(/^export /, ''))
    .filter((text) => !/passw(?:or)?d/i.test(text))
    .join('\n');
}

const usesTarget = (doc: SourceDoc, target: string): boolean => doc.text.includes(`targetName: '${target}'`);

/**
 * The `page.getBy…('…')` locators the existing specs of a site use. Only specs that test this one site
 * are read: in a file with two sites nothing says which of them a locator belongs to.
 */
export function knownLocators(specs: readonly SourceDoc[], target: string): string[] {
  const found = specs
    .filter((s) => usesTarget(s, target))
    .filter((s) => new Set([...s.text.matchAll(/targetName: '(\w+)'/g)].map((m) => m[1])).size === 1)
    .flatMap((s) =>
      [...s.text.matchAll(/\bpage\.getBy\w+\('[^']*'(?:, \{ name: '[^']*' \})?\)/g)].map((m) => m[0]),
    );
  return [...new Set(found)].sort((a, b) => a.localeCompare(b));
}

/** The test id attribute the site's own specs set, if any of them sets one. */
export function testIdAttributeOf(specs: readonly SourceDoc[], target: string): string | undefined {
  for (const s of specs) {
    const own = new RegExp(`targetName: '${target}', testIdAttribute: '([\\w-]+)'`).exec(s.text)?.[1];
    if (own) return own;
  }
  return undefined;
}
