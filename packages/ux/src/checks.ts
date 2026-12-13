/**
 * The UX checks, each returning findings for the page as it is now. A spec loads a page, runs the
 * checks it needs and compares the findings with the reviewed known ones (see known.ts).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import {
  clippedText,
  finding,
  type Finding,
  type FocusStop,
  horizontalScroll,
  keyboardWalk,
  motionUnderReduce,
  overlaps,
  PSEUDO_LETTERS,
  smallTargets,
} from './analyse';
import {
  focusState,
  measureBoxes,
  measureClips,
  measureMotion,
  pseudoLocalisePage,
  TEXT_SPACING_CSS,
  unfocusedLooks,
} from './collect';

/** The widths the responsive check covers: a small phone, a tablet, a laptop and a desktop. */
export const WIDTHS = [360, 768, 1280, 1920] as const;
/** Widths at which pages are used by touch, where targets must be 44 px. */
export const TOUCH_WIDTHS = [360, 768];

/** Sideways scroll, overlaps and clipped text, plus 44 px targets when `touch` is set. */
export async function checkLayout(
  page: Page,
  check: string,
  { touch = false, minTarget = 44 } = {},
): Promise<Finding[]> {
  const { boxes, scrollWidth, viewportWidth, wide } = await measureBoxes(page);
  return [
    ...horizontalScroll(check, scrollWidth, viewportWidth, wide),
    ...overlaps(check, boxes),
    ...clippedText(check, await measureClips(page)),
    ...(touch ? smallTargets(check, boxes, minTarget) : []),
  ];
}

/** The layout check at one width (the height is kept in proportion), after the page settles. */
export async function checkAtWidth(page: Page, width: number): Promise<Finding[]> {
  await page.setViewportSize({ width, height: Math.max(640, Math.round(width * 0.6)) });
  await page.waitForLoadState('domcontentloaded');
  return checkLayout(page, `responsive-${width}`, { touch: TOUCH_WIDTHS.includes(width) });
}

/**
 * WCAG 1.4.10 reflow: at 320 CSS px wide, the same as 1280 px at 400% zoom, nothing scrolls sideways
 * and no text is cut off. Content that needs two dimensions (a data table, a chart) may scroll inside
 * its own container; that does not make the page scroll.
 */
export async function checkReflow(page: Page): Promise<Finding[]> {
  await page.setViewportSize({ width: 320, height: 256 });
  const { scrollWidth, viewportWidth, wide } = await measureBoxes(page);
  return [
    ...horizontalScroll('reflow', scrollWidth, viewportWidth, wide),
    ...clippedText('reflow', await measureClips(page)),
  ];
}

/**
 * 200% zoom: a 1280 px window at 200% lays out like a 640 px one with twice the pixel density.
 * Playwright cannot zoom the browser, so the check sets that viewport (in a context made with
 * deviceScaleFactor 2 for screenshots that look the part).
 */
export async function checkZoom200(page: Page): Promise<Finding[]> {
  await page.setViewportSize({ width: 640, height: 400 });
  return checkLayout(page, 'zoom-200');
}

/** WCAG 1.4.12: with the user's text spacing forced, nothing is cut off or drawn over something else. */
export async function checkTextSpacing(page: Page): Promise<Finding[]> {
  await page.addStyleTag({ content: TEXT_SPACING_CSS });
  return checkLayout(page, 'text-spacing');
}

/** Every text node 40% longer and accented: what a translation does to the layout. */
export async function checkPseudoLocale(page: Page): Promise<Finding[]> {
  await pseudoLocalisePage(page, PSEUDO_LETTERS);
  return checkLayout(page, 'pseudo-locale');
}

/** The page mirrored right to left, as Arabic or Hebrew would show it. */
export async function checkRightToLeft(page: Page): Promise<Finding[]> {
  await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
  return checkLayout(page, 'rtl');
}

/** With "reduce motion" on, nothing animates and transitions are short. */
export async function checkReducedMotion(page: Page): Promise<Finding[]> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return motionUnderReduce('reduced-motion', await measureMotion(page));
}

/** axe's colour contrast rule in one theme (the page's own prefers-color-scheme styles). */
export async function checkContrast(page: Page, theme: 'light' | 'dark'): Promise<Finding[]> {
  await page.emulateMedia({ colorScheme: theme });
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  return results.violations.flatMap((v) =>
    v.nodes.map((n) =>
      finding(
        `contrast-${theme}`,
        'color-contrast',
        n.target.join(' '),
        n.failureSummary?.split('\n').pop()?.trim() ?? v.help,
      ),
    ),
  );
}

/**
 * Walks the page with Tab from the top: every stop must show focus, follow document order, and the
 * walk must reach every focusable element without being held in a loop. `maxStops` bounds the walk.
 */
export async function checkKeyboard(page: Page, { maxStops = 80 } = {}): Promise<Finding[]> {
  const baseline = await unfocusedLooks(page);
  const stops: FocusStop[] = [];
  let first: string | undefined;
  for (let i = 0; i < maxStops; i++) {
    await page.keyboard.press('Tab');
    const state = await focusState(page);
    if (!state) {
      if (stops.length) break; // focus left the page: the walk is complete
      continue;
    }
    // Elements can share a name (every todo's "Toggle Todo"): a stop is known by its place in the page.
    const id = state.domIndex >= 0 ? `#${state.domIndex}` : state.target;
    if (id === first) break;
    first ??= id;
    stops.push({
      target: state.target,
      domIndex: state.domIndex,
      positiveTabindex: state.positiveTabindex,
      visible: state.domIndex < 0 || state.look !== baseline[state.domIndex],
    });
    if (stops.filter((s) => (s.domIndex >= 0 ? `#${s.domIndex}` : s.target) === id).length > 1) break; // a loop
  }
  return keyboardWalk('keyboard', stops, baseline.length);
}

/**
 * Escape closes a menu or dialog. Open means drawn and exposed to assistive tech; closed means gone
 * for everyone: not drawn, drawn off-screen but hidden from assistive tech (a drawer that slides out
 * keeps its box but gets aria-hidden), or removed from the page.
 *
 * Escape is pressed only once the dialog is open by that test, and the page has painted twice since:
 * a menu can show its items before it counts as open (react-burger-menu, on SauceDemo, unhides them,
 * then sets aria-hidden="false", then binds its Escape handler after the next paint). An Escape
 * pressed in that gap closes nothing, and the check would blame the site for its own timing.
 */
export async function checkEscapeCloses(
  page: Page,
  open: () => Promise<void>,
  dialog: Locator,
  name: string,
): Promise<Finding[]> {
  await open();
  const handle = await dialog.elementHandle({ timeout: 3_000 }).catch(() => null);
  if (!handle) return [finding('escape', 'escape-closes', name, 'the dialog did not open')];
  // Menus and drawers slide in and out: wait for each state rather than look once.
  const reached = (want: 'open' | 'closed') =>
    page
      .waitForFunction(
        ([el, state]) => {
          if (!el.isConnected) return state === 'closed';
          const shown = el.checkVisibility() && el.closest('[aria-hidden="true"]') === null;
          return state === 'open' ? shown : !shown;
        },
        [handle, want] as const,
        { timeout: 3_000 },
      )
      .then(
        () => true,
        () => false,
      );
  if (!(await reached('open'))) return [finding('escape', 'escape-closes', name, 'the dialog did not open')];
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  await page.keyboard.press('Escape');
  return (await reached('closed'))
    ? []
    : [finding('escape', 'escape-closes', name, 'Escape left the dialog open')];
}
