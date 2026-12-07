/**
 * The judgement half of each UX check: plain functions over what the browser measured, so every rule
 * is unit-tested without a browser. The measuring half is in collect.ts.
 */

/** One problem on one element. `key` is stable across runs, so a reviewed finding can be listed as known. */
export interface Finding {
  check: string;
  rule: string;
  target: string;
  detail: string;
  key: string;
}

/** An element as the browser laid it out, in page coordinates (CSS pixels). */
export interface Box {
  target: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Index in document order, and of the nearest measured ancestor (-1 when none). */
  index: number;
  parent: number;
  /** A link or button inside running text: exempt from target size (WCAG 2.5.8 "inline"). */
  inline?: boolean;
  /** position: fixed or sticky: drawn over the page by design. */
  pinned?: boolean;
  /** Can be clicked or focused. */
  interactive?: boolean;
  /**
   * A form control and what is drawn in its place (its label, or a sibling standing in for it, as in
   * a styled select or checkbox) share a group: they overlap by design.
   */
  group?: string;
}

export const finding = (check: string, rule: string, target: string, detail: string): Finding => ({
  check,
  rule,
  target,
  detail,
  key: `${check}:${rule}:${target}`,
});

/** The page scrolls sideways: wider than the viewport by more than a pixel of rounding. */
export function horizontalScroll(
  check: string,
  scrollWidth: number,
  viewportWidth: number,
  wide: string[] = [],
): Finding[] {
  return scrollWidth > viewportWidth + 1
    ? [
        finding(
          check,
          'no-sideways-scroll',
          'page',
          `page is ${scrollWidth} px wide in a ${viewportWidth} px viewport${wide.length ? `; past the edge: ${wide.join(', ')}` : ''}`,
        ),
      ]
    : [];
}

/** Interactive elements smaller than `min` px in either direction, except links inside running text. */
export function smallTargets(check: string, boxes: Box[], min = 44): Finding[] {
  return boxes
    .filter((b) => b.interactive && !b.inline && (b.width < min - 0.5 || b.height < min - 0.5))
    .map((b) =>
      finding(
        check,
        'touch-target',
        b.target,
        `${Math.round(b.width)}x${Math.round(b.height)} px, under ${min} px`,
      ),
    );
}

const isAncestor = (boxes: Box[], a: Box, b: Box) => {
  for (let p = b.parent; p >= 0; p = boxes[p]?.parent ?? -1) if (p === a.index) return true;
  return false;
};

/**
 * Two elements drawn over each other: an intersection of more than `minArea` px² between elements
 * that are not nested, neither pinned (a sticky header covers content by design).
 */
export function overlaps(check: string, boxes: Box[], minArea = 16): Finding[] {
  const found: Finding[] = [];
  const shown = boxes.filter((b) => !b.pinned && b.width > 0 && b.height > 0);
  const sorted = [...shown].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.x >= a.x + a.width) break; // sorted by x: nothing further right can touch a
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w <= 0 || h <= 0 || w * h <= minArea) continue;
      if (isAncestor(boxes, a, b) || isAncestor(boxes, b, a)) continue;
      if (a.group && a.group === b.group) continue;
      const [first, second] = a.index < b.index ? [a, b] : [b, a];
      found.push(
        finding(
          check,
          'no-overlap',
          `${first.target} / ${second.target}`,
          `${Math.round(w)}x${Math.round(h)} px drawn over each other`,
        ),
      );
    }
  }
  return found;
}

/** Text an element cuts off: its content is wider or taller than the box that hides the rest. */
export interface Clip {
  target: string;
  text: string;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}

export function clippedText(check: string, clips: Clip[]): Finding[] {
  return (
    clips
      // Two pixels of rounding (line height, descenders) is not cut-off text.
      .filter((c) => c.scrollWidth > c.clientWidth + 2 || c.scrollHeight > c.clientHeight + 2)
      .map((c) =>
        finding(
          check,
          'no-clipped-text',
          c.target,
          `"${c.text.slice(0, 40)}" needs ${c.scrollWidth}x${c.scrollHeight} px, has ${c.clientWidth}x${c.clientHeight}`,
        ),
      )
  );
}

/** One stop of a keyboard walk: what had focus, and whether anything showed it. */
export interface FocusStop {
  target: string;
  /** Position among the page's focusable elements in document order (-1: not one of them). */
  domIndex: number;
  visible: boolean;
  /** A positive tabindex: jumps the queue, the usual cause of a confusing focus order. */
  positiveTabindex?: boolean;
}

/**
 * Judges a walk with Tab from the top of the page. `total` is the number of focusable elements in
 * document order; the walk ends when focus leaves the page (body) or comes back to the first stop.
 */
export function keyboardWalk(check: string, stops: FocusStop[], total: number): Finding[] {
  const found: Finding[] = [];
  // Elements can share a name (every todo's "Toggle Todo"): a stop is known by its place in the page.
  const id = (s: FocusStop) => (s.domIndex >= 0 ? `#${s.domIndex}` : s.target);
  const seen = new Set<string>();
  for (const [i, stop] of stops.entries()) {
    if (seen.has(id(stop))) {
      // Back at a stop already visited: the end of the walk, or a trap if elements were never reached.
      if (seen.size < total)
        found.push(
          finding(
            check,
            'no-keyboard-trap',
            stop.target,
            `focus came back here after ${seen.size} of ${total} elements`,
          ),
        );
      break;
    }
    seen.add(id(stop));
    if (!stop.visible)
      found.push(finding(check, 'visible-focus', stop.target, 'focus shows no outline, ring or change'));
    if (stop.positiveTabindex)
      found.push(
        finding(check, 'focus-order', stop.target, 'positive tabindex takes it out of document order'),
      );
    const previous = stops[i - 1];
    if (
      previous &&
      stop.domIndex >= 0 &&
      previous.domIndex >= 0 &&
      stop.domIndex < previous.domIndex &&
      !stop.positiveTabindex
    )
      found.push(
        finding(
          check,
          'focus-order',
          stop.target,
          `reached after ${previous.target}, which comes later in the page`,
        ),
      );
  }
  return found;
}

/** An element still moving when the user asked for less motion. */
export interface Motion {
  target: string;
  animation: string;
  animationSeconds: number;
  transitionSeconds: number;
}

export function motionUnderReduce(check: string, moving: Motion[], maxTransitionS = 0.2): Finding[] {
  return moving.flatMap((m) => [
    ...(m.animation !== 'none' && m.animationSeconds > 0.01
      ? [finding(check, 'reduced-motion', m.target, `animation ${m.animation} runs ${m.animationSeconds}s`)]
      : []),
    ...(m.transitionSeconds > maxTransitionS
      ? [finding(check, 'reduced-motion', m.target, `transition of ${m.transitionSeconds}s`)]
      : []),
  ]);
}

/** Splits findings into new (fail), known (listed and still there) and fixed (listed, now gone). */
export function againstKnown(findings: Finding[], known: Record<string, string>) {
  const keys = new Set(findings.map((f) => f.key));
  return {
    new: findings.filter((f) => !(f.key in known)),
    known: findings.filter((f) => f.key in known),
    fixed: Object.keys(known).filter((k) => !keys.has(k)),
  };
}

/** One line per finding, for a test's failure message. */
export const describe = (findings: Finding[]) =>
  findings.map((f) => `${f.rule} ${f.target}: ${f.detail}`).join('\n');

/** Turns text into a pseudo-locale: accented letters and 40% longer, so clipped and hard-coded text shows. */
/** Accented stand-ins for ASCII letters: still readable, obviously not English. */
export const PSEUDO_LETTERS: Record<string, string> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  w: 'ŵ',
  y: 'ý',
  z: 'ž',
  A: 'Á',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  L: 'Ļ',
  N: 'Ñ',
  O: 'Ö',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  Y: 'Ý',
  Z: 'Ž',
};

/** Turns text into a pseudo-locale: accented letters and 40% longer, so clipped and hard-coded text shows. */
export function pseudoLocalise(text: string): string {
  const map = PSEUDO_LETTERS;
  const core = text.replace(/[A-Za-z]/g, (c) => map[c] ?? c);
  const letters = text.replace(/\s/g, '').length;
  if (!letters) return text;
  return `[${core}${' ~'.repeat(Math.max(1, Math.ceil((letters * 0.4) / 2)))}]`;
}
