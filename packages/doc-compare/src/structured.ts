/**
 * JSON and XML, compared deeply: every value at every path, with paths that are meant to change left
 * out. A path is written the way a reader points at it, `order.lines[0].price`, and an ignored path may
 * use `*` for any one key or index (`lines[*].id`) and `**` for any depth (`**.updatedAt`).
 * Each difference names its path: "order.total: expected 25, got 24".
 */
import { XMLParser } from 'fast-xml-parser';

export interface StructuredOptions {
  /** Paths left out of the comparison, with `*` and `**` as above. */
  ignore?: string[];
  /** Largest difference between two numbers that still counts as equal (default 0). */
  tolerance?: number;
  /** Compare arrays as sets: same members in any order (default false: order matters). */
  unorderedArrays?: boolean;
}

/** A path pattern as a regular expression over the dotted paths this module writes. */
function patternOf(path: string): RegExp {
  // Read the pattern token by token, so the wildcards are seen before anything is escaped.
  const source = path.replace(/\*\*\.|\[\*\]|\*|[^*[]+|\[/g, (token) => {
    if (token === '**.') return '(?:.+\\.)?'; // any depth, or none
    if (token === '[*]') return '\\[\\d+\\]'; // any index
    if (token === '*') return '[^.\\[]+'; // any one key
    return token.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(`^${source}$`);
}

const join = (base: string, key: string | number) =>
  typeof key === 'number' ? `${base}[${key}]` : base ? `${base}.${key}` : key;

const describe = (value: unknown) => (value === undefined ? 'nothing' : JSON.stringify(value));

/** Differences between two parsed JSON values, as sentences naming each path. */
export function compareJson(expected: unknown, actual: unknown, options: StructuredOptions = {}): string[] {
  const ignored = (options.ignore ?? []).map(patternOf);
  const tolerance = options.tolerance ?? 0;
  const differences: string[] = [];
  const isIgnored = (path: string) => ignored.some((p) => p.test(path));

  const walk = (path: string, e: unknown, a: unknown): void => {
    if (path && isIgnored(path)) return;
    const where = path || 'the document';
    if (Array.isArray(e) && Array.isArray(a)) {
      if (options.unorderedArrays) {
        const remaining = [...a];
        e.forEach((item, i) => {
          const at = remaining.findIndex((candidate) => compareJson(item, candidate, options).length === 0);
          if (at === -1)
            differences.push(`${join(path, i)}: ${describe(item)} has no equal in the actual array`);
          else remaining.splice(at, 1);
        });
        for (const extra of remaining) differences.push(`${where}: ${describe(extra)} is not expected`);
        return;
      }
      const length = Math.max(e.length, a.length);
      for (let i = 0; i < length; i++) {
        const p = join(path, i);
        if (isIgnored(p)) continue;
        if (i >= a.length) differences.push(`${p} is missing`);
        else if (i >= e.length) differences.push(`${p} is not expected`);
        else walk(p, e[i], a[i]);
      }
      return;
    }
    if (isObject(e) && isObject(a)) {
      for (const key of Object.keys(e)) {
        const p = join(path, key);
        if (isIgnored(p)) continue;
        if (!(key in a)) differences.push(`${p} is missing`);
        else walk(p, e[key], a[key]);
      }
      for (const key of Object.keys(a)) {
        const p = join(path, key);
        if (!(key in e) && !isIgnored(p)) differences.push(`${p} is not expected`);
      }
      return;
    }
    if (typeof e === 'number' && typeof a === 'number') {
      if (Math.abs(e - a) > tolerance + 1e-9) differences.push(`${where}: expected ${e}, got ${a}`);
      return;
    }
    if (!Object.is(e, a)) differences.push(`${where}: expected ${describe(e)}, got ${describe(a)}`);
  };
  walk('', expected, actual);
  return differences;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * An XML document as the object compareJson walks: elements as keys, attributes as `@name`, text as
 * `#text`. Values stay strings, so "007" and "7" differ as they do in the file; numbers are compared
 * as text unless both sides are numeric (tolerance then applies via `numbers: true`).
 */
export function parseXml(text: string, numbers = false): unknown {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    parseTagValue: numbers,
    parseAttributeValue: numbers,
    trimValues: true,
    ignoreDeclaration: true,
  }).parse(text);
}

/** Differences between two XML documents, as sentences naming each path (`order.line[1].@sku`). */
export function compareXml(expected: string, actual: string, options: StructuredOptions = {}): string[] {
  const numbers = options.tolerance !== undefined;
  return compareJson(parseXml(expected, numbers), parseXml(actual, numbers), options);
}
