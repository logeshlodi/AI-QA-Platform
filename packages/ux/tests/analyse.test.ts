// Unit tests for the UX analysis: small targets, overlapping and overflowing boxes, and the
// keyboard focus walk.
import { describe as group, expect, it } from 'vitest';
import {
  againstKnown,
  type Box,
  clippedText,
  describe,
  horizontalScroll,
  keyboardWalk,
  motionUnderReduce,
  overlaps,
  pseudoLocalise,
  smallTargets,
} from '../src/analyse';
import { budgetFindings } from '../src/budgets';

const box = (over: Partial<Box> & { index: number }): Box => ({
  target: `el${over.index}`,
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  parent: -1,
  ...over,
});

group('horizontal scroll', () => {
  it('allows a pixel of rounding, not more', () => {
    expect(horizontalScroll('r', 361, 360)).toEqual([]);
    expect(horizontalScroll('r', 400, 360)[0]).toMatchObject({
      rule: 'no-sideways-scroll',
      key: 'r:no-sideways-scroll:page',
    });
  });
});

group('touch targets', () => {
  it('flags small interactive elements, not text or inline links', () => {
    const boxes = [
      box({ index: 0, interactive: true, width: 40, height: 44 }),
      box({ index: 1, interactive: true, width: 44, height: 44 }),
      box({ index: 2, interactive: false, width: 10, height: 10 }),
      box({ index: 3, interactive: true, inline: true, width: 30, height: 18 }),
    ];
    expect(smallTargets('t', boxes).map((f) => f.target)).toEqual(['el0']);
  });
});

group('overlaps', () => {
  it('flags siblings drawn over each other', () => {
    const found = overlaps('o', [box({ index: 0 }), box({ index: 1, x: 50, y: 10 })]);
    expect(found).toHaveLength(1);
    expect(found[0]!.target).toBe('el0 / el1');
  });

  it('ignores nesting, pinned elements, a touch under the threshold and boxes side by side', () => {
    expect(
      overlaps('o', [box({ index: 0 }), box({ index: 1, x: 10, y: 10, width: 20, height: 20, parent: 0 })]),
    ).toEqual([]);
    expect(overlaps('o', [box({ index: 0, pinned: true }), box({ index: 1, x: 50 })])).toEqual([]);
    expect(overlaps('o', [box({ index: 0 }), box({ index: 1, x: 97, y: 47 })])).toEqual([]);
    expect(overlaps('o', [box({ index: 0 }), box({ index: 1, x: 100 })])).toEqual([]);
  });

  it('lets a form control and its own label or stand-in overlap', () => {
    const control = box({ index: 0, group: 'control-0' });
    expect(overlaps('o', [control, box({ index: 1, x: 10, group: 'control-0' })])).toEqual([]);
    expect(overlaps('o', [control, box({ index: 1, x: 10, group: 'control-1' })])).toHaveLength(1);
  });

  it('finds a grandchild as nested through a parent that was measured', () => {
    const boxes = [
      box({ index: 0 }),
      box({ index: 1, parent: 0, width: 80 }),
      box({ index: 2, parent: 1, width: 40 }),
    ];
    expect(overlaps('o', boxes)).toEqual([]);
  });
});

group('clipped text', () => {
  it('flags content bigger than its box', () => {
    const clip = {
      target: 'span',
      text: 'A long label',
      clientWidth: 50,
      clientHeight: 20,
      scrollHeight: 20,
    };
    expect(clippedText('c', [{ ...clip, scrollWidth: 52 }])).toEqual([]); // rounding, not clipping
    expect(clippedText('c', [{ ...clip, scrollWidth: 90 }])[0]!.detail).toContain(
      'needs 90x20 px, has 50x20',
    );
  });
});

group('keyboard walk', () => {
  const stop = (target: string, domIndex: number, visible = true) => ({ target, domIndex, visible });

  it('passes a walk in document order with visible focus', () => {
    expect(keyboardWalk('k', [stop('a', 0), stop('b', 1), stop('c', 2)], 3)).toEqual([]);
  });

  it('flags invisible focus, a step back in document order and a positive tabindex', () => {
    const found = keyboardWalk(
      'k',
      [stop('a', 0), stop('c', 2, false), { ...stop('b', 1), positiveTabindex: true }],
      3,
    );
    expect(found.map((f) => `${f.rule} ${f.target}`)).toEqual(['visible-focus c', 'focus-order b']);
  });

  it('tells apart elements that share a name by their place in the page', () => {
    const walk = [
      stop('input "Toggle Todo"', 2),
      stop('input "Toggle Todo"', 3),
      stop('input "Toggle Todo"', 4),
    ];
    expect(keyboardWalk('k', walk, 3)).toEqual([]);
  });

  it('flags a trap: focus comes back before every element was reached', () => {
    const found = keyboardWalk('k', [stop('a', 0), stop('b', 1), stop('a', 0)], 5);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      rule: 'no-keyboard-trap',
      detail: 'focus came back here after 2 of 5 elements',
    });
  });
});

group('reduced motion', () => {
  it('flags animations and long transitions only', () => {
    const found = motionUnderReduce('m', [
      { target: 'spinner', animation: 'spin', animationSeconds: 1, transitionSeconds: 0 },
      { target: 'button', animation: 'none', animationSeconds: 0, transitionSeconds: 0.15 },
      { target: 'drawer', animation: 'none', animationSeconds: 0, transitionSeconds: 0.5 },
    ]);
    expect(found.map((f) => f.target)).toEqual(['spinner', 'drawer']);
  });
});

group('known findings', () => {
  it('splits into new, known and fixed', () => {
    const findings = horizontalScroll('a', 500, 360).concat(horizontalScroll('b', 500, 360));
    const result = againstKnown(findings, {
      'a:no-sideways-scroll:page': 'reviewed',
      'gone:rule:x': 'fixed since',
    });
    expect(result.new.map((f) => f.key)).toEqual(['b:no-sideways-scroll:page']);
    expect(result.known).toHaveLength(1);
    expect(result.fixed).toEqual(['gone:rule:x']);
    expect(describe(result.new)).toBe('no-sideways-scroll page: page is 500 px wide in a 360 px viewport');
  });
});

group('pseudo-locale', () => {
  it('accents letters, keeps the rest and lengthens by about 40%', () => {
    const out = pseudoLocalise('Sign in');
    expect(out).toMatch(/^\[Šîĝñ îñ( ~)+\]$/);
    expect(out.length).toBeGreaterThanOrEqual(Math.round('Sign in'.length * 1.4));
    expect(pseudoLocalise('   ')).toBe('   ');
  });
});

group('UX budgets', () => {
  it('passes within the good lines and flags shift and slow responses past them', () => {
    expect(budgetFindings('home', { cls: 0.05, inpMs: 120 })).toEqual([]);
    expect(budgetFindings('home', { cls: 0.05 })).toEqual([]); // no interaction: no INP to judge
    expect(budgetFindings('home', { cls: 0.12, inpMs: 350 }).map((f) => f.rule)).toEqual(['cls', 'inp']);
    expect(budgetFindings('home', undefined)[0]!.rule).toBe('measured');
  });
});
