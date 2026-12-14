/**
 * Text, compared line by line with a real diff (longest common subsequence), so one added line is one
 * difference and not every line after it. Parts meant to change (dates, ids, durations) are masked
 * first: each match of a mask becomes `*` on both sides.
 */

export interface TextOptions {
  /** Each match is replaced by `*` before comparing. */
  masks?: RegExp[];
  /** Compare runs of spaces as one space, and ignore spaces at either end of a line (default true). */
  collapseSpaces?: boolean;
  /** Lines left out when they match one of these (a running footer, a page number). */
  drop?: RegExp[];
  /**
   * Each match is cut out of the text before it is split into lines, so a match may cross line
   * breaks. For text that repeats where the layout puts it (a table header at the top of each page)
   * and that a PDF reader may split over lines or join to a neighbouring line, so dropping whole
   * lines would miss it or take the neighbour's words with it.
   */
  remove?: RegExp[];
  /** Leave out empty lines (default false). */
  ignoreEmptyLines?: boolean;
  /**
   * Compare word by word instead of line by line (default false), for text whose line breaks depend
   * on the fonts that laid it out. Differences then name words: "word 41: expected …".
   */
  words?: boolean;
}

/** The lines of a text as they are compared: masked, trimmed and filtered as the options say. */
export function normaliseLines(text: string, options: TextOptions = {}): string[] {
  const collapse = options.collapseSpaces ?? true;
  // Cut before the text is split, so a match may run across line breaks.
  const cut = (options.remove ?? []).reduce(
    (t, part) =>
      t.replace(new RegExp(part.source, part.flags.includes('g') ? part.flags : `${part.flags}g`), ''),
    text,
  );
  const lines = cut
    .replaceAll('\r\n', '\n')
    .replace(/\n$/, '') // a final line break ends the last line; it does not start another
    .split('\n')
    .map((line) => {
      const masked = (options.masks ?? []).reduce(
        (l, mask) =>
          l.replace(new RegExp(mask.source, mask.flags.includes('g') ? mask.flags : `${mask.flags}g`), '*'),
        line,
      );
      return collapse ? masked.replace(/\s+/g, ' ').trim() : masked.trimEnd();
    });
  const kept = options.drop ? lines.filter((l) => !options.drop!.some((d) => d.test(l))) : lines;
  if (options.words) return kept.flatMap((l) => l.split(/\s+/)).filter((w) => w !== '');
  return options.ignoreEmptyLines ? kept.filter((l) => l !== '') : kept;
}

type Step = { kind: 'same' | 'missing' | 'extra'; line: string; at: number };

/** The edit script from `want` to `got`: lines kept, lines missing from got, lines got has extra. */
function diff(want: string[], got: string[]): Step[] {
  const n = want.length;
  const m = got.length;
  // lcs[i][j]: length of the longest common subsequence of want[i..] and got[j..].
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i]![j] = want[i] === got[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const steps: Step[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && want[i] === got[j]) {
      steps.push({ kind: 'same', line: want[i]!, at: j });
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      steps.push({ kind: 'extra', line: got[j]!, at: j });
      j++;
    } else {
      steps.push({ kind: 'missing', line: want[i]!, at: j });
      i++;
    }
  }
  return steps;
}

/**
 * Differences between two texts, as sentences numbered by the actual text's lines. A line that
 * changed is reported once ("line 4: expected …, got …"), not as one missing and one extra line.
 */
export function compareLines(
  expected: string,
  actual: string,
  options: TextOptions = {},
  where = '',
): string[] {
  const prefix = where ? `${where}, ` : '';
  const unit = options.words ? 'word' : 'line';
  const steps = diff(normaliseLines(expected, options), normaliseLines(actual, options));
  const differences: string[] = [];
  for (let k = 0; k < steps.length; k++) {
    const step = steps[k]!;
    const next = steps[k + 1];
    if (step.kind === 'same') continue;
    // A missing line next to an extra one is the same line, changed.
    if (next && next.kind !== 'same' && next.kind !== step.kind) {
      const [was, now] = step.kind === 'missing' ? [step, next] : [next, step];
      differences.push(`${prefix}${unit} ${now.at + 1}: expected "${was.line}", got "${now.line}"`);
      k++;
    } else if (step.kind === 'missing')
      differences.push(`${prefix}a ${unit} is missing before ${unit} ${step.at + 1}: "${step.line}"`);
    else differences.push(`${prefix}${unit} ${step.at + 1} is not expected: "${step.line}"`);
  }
  return differences;
}
