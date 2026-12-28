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
  /** What a method already clicks: `checkoutPage.fillCustomer` clicks `checkoutPage.continueButton`. */
  clicks: Record<string, string>;
  /** The site's test id attribute, when it is not the framework's default. */
  testIdAttribute?: string;
}

const FIELD = /^ {2}readonly (\w+): (\w+);/;
const METHOD = /^ {2}(?:async )?(\w+)\(([^)]*)\): ([^{]+) \{/;
const DOC = /^ {2}\/\*\* (.+) \*\/$/;

const withNote = (line: string, note: string | undefined): string => (note ? `${line} // ${note}` : line);

/**
 * One class's public members as text: `title: Locator // Page title`. A locator's words come from
 * its `.describe()`, a method's from the one-line comment above it.
 */
export function classApi(name: string, code: string): string {
  const lines = code.split('\n');
  const members = lines.flatMap((line, i): string[] => {
    const field = FIELD.exec(line);
    if (field) {
      const assigned = lines.find((l) => l.trimStart().startsWith(`this.${field[1]} = `)) ?? '';
      return [withNote(`  ${field[1]}: ${field[2]}`, /\.describe\('([^']+)'\)/.exec(assigned)?.[1])];
    }
    const method = METHOD.exec(line);
    if (!method || method[1] === 'constructor') return [];
    const doc = DOC.exec(lines[i - 1] ?? '')?.[1];
    return [withNote(`  ${method[1]}(${method[2]}): ${method[3]!.trim()}`, doc)];
  });
  // A component's root is declared in its constructor: `constructor(readonly root: Locator)`.
  const root = /^ {2}constructor\((?:public )?readonly (\w+): (\w+)\)/m.exec(code);
  if (root) members.unshift(`  ${root[1]}: ${root[2]} // The whole element`);
  // goto() is on the base class, so a page object's own file does not show it.
  if (/extends BasePage\b/.test(code)) members.unshift('  goto(): Promise<void> // Open this page');
  // The address lets a spec check which page is shown without guessing its name.
  const address = /readonly path = '([^']+)'/.exec(code)?.[1];
  const head = address ? `${name}, at '${address}':` : `${name}:`;
  return [head, ...members].join('\n');
}

/** The methods of a page object that end with a click, and what they click. */
export function endingClicks(fixture: string, code: string): Record<string, string> {
  const found: Record<string, string> = {};
  let method: string | undefined;
  let last = '';
  for (const line of code.split('\n')) {
    method = METHOD.exec(line)?.[1] ?? method;
    if (line === '  }' && method) {
      const target = /^await this\.(\w+)\.click\(\);$/.exec(last)?.[1];
      if (target) found[`${fixture}.${method}`] = `${fixture}.${target}`;
      method = undefined;
    }
    last = line.trim();
  }
  return found;
}

/**
 * The code without a click that the line above it has already made. After `fillCustomer()`, which ends
 * by clicking Continue, `continueButton.click()` waits for a button that has gone (28 Dec 2026).
 */
export function withoutRepeatedClicks(code: string, clicks: SiteApi['clicks']): string {
  let clicked: string | undefined;
  return code
    .split('\n')
    .filter((line) => {
      const call = /^await ([\w.]+)\(/.exec(line.trim())?.[1];
      const repeated = clicked !== undefined && call === `${clicked}.click`;
      if (call && !repeated) clicked = clicks[call];
      return !repeated;
    })
    .join('\n');
}

/** The members text read back: each fixture and class with its members and their types. */
function memberTypes(members: string): { fixtures: string[]; types: Map<string, Map<string, string>> } {
  const types = new Map<string, Map<string, string>>();
  const fixtures: string[] = [];
  let current: Map<string, string> | undefined;
  for (const line of members.split('\n')) {
    const head = line.endsWith(':') ? /^\w+/.exec(line)?.[0] : undefined;
    // `title: Locator` has the type Locator; `card(productName: string): ProductCard` gives a ProductCard.
    const member = /^ {2}(\w+)(?:\([^)]*\))?: (\w+)/.exec(line);
    if (head) {
      current = new Map();
      types.set(head, current);
      if (line.startsWith(`${head} (fixture)`)) fixtures.push(head);
    } else if (member) current?.set(member[1]!, member[2] ?? '');
  }
  return { fixtures, types };
}

/** `inventoryPage.card('A').addToCart()` calls a button as if it were a function: it means a click. */
function clickCalledLocators(
  code: string,
  fixtures: readonly string[],
  types: ReadonlyMap<string, ReadonlyMap<string, string>>,
): string {
  const chain = new RegExp(String.raw`(?<![\w.$])(${fixtures.join('|')})((?:\.\w+(?:\([^()\n]*\))?)+)`, 'g');
  return code.replace(chain, (written, fixture: string, rest: string) => {
    let type: string | undefined = fixture;
    let out = fixture;
    for (const [part, name, args] of rest.matchAll(/\.(\w+)(\([^()\n]*\))?/g)) {
      type = type && types.get(type)?.get(name!);
      out += type === 'Locator' && args === '()' ? `.${name}.click()` : part;
    }
    return out || written;
  });
}

/**
 * Corrects a member called on the wrong page object, when only one place has it: `inventoryPage.items`
 * becomes `cartPage.items`, `inventoryPage.cartBadge` becomes `inventoryPage.header.cartBadge`. A
 * locator called like a function becomes a click. The type check would refuse the line as it was;
 * where two page objects have the member, it stays.
 */
export function repairMembers(code: string, members: string): string {
  const { fixtures, types } = memberTypes(members);
  if (!fixtures.length) return code;
  /** Where a fixture has the member: on itself, or on a component it holds. */
  const placesOn = (fixture: string, member: string): string[] => {
    const own = types.get(fixture)!;
    if (own.has(member)) return [`${fixture}.${member}`];
    return [...own]
      .filter(([, type]) => types.get(type)?.has(member))
      .map(([part]) => `${fixture}.${part}.${member}`);
  };
  const used = new RegExp(String.raw`(?<![\w.$])(${fixtures.join('|')})\.(\w+)`, 'g');
  const placed = code.replace(used, (written, fixture: string, member: string) => {
    const here = placesOn(fixture, member);
    const places = here.length ? here : fixtures.flatMap((f) => placesOn(f, member));
    return places.length === 1 ? places[0]! : written;
  });
  return clickCalledLocators(placed, fixtures, types);
}

/** Whether the code uses a member no listed page object has, such as a `checkoutPage.tax` it made up. */
export function usesUnknownMember(code: string, members: string): boolean {
  const { fixtures, types } = memberTypes(members);
  return fixtures.some((f) =>
    [...code.matchAll(new RegExp(String.raw`(?<![\w.$])${f}\.(\w+)`, 'g'))].some(
      (m) => !types.get(f)!.has(m[1]!),
    ),
  );
}

/** The exported types and constant lists in a source file, passwords left out. */
export function dataTypes(code: string): string {
  const found = [
    ...code.matchAll(/^export type [^;]+;/gm),
    ...code.matchAll(/^export interface \w+ \{[\s\S]*?^\}/gm),
    ...code.matchAll(/^export const \w+ = \{[\s\S]*?^\} as const;/gm),
  ];
  return found
    .toSorted((a, b) => a.index - b.index)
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
    const own = new RegExp(String.raw`targetName: '${target}', testIdAttribute: '([\w-]+)'`).exec(
      s.text,
    )?.[1];
    if (own) return own;
  }
  return undefined;
}
