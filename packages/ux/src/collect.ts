/**
 * The measuring half: functions run inside the page through page.evaluate. Each is self-contained
 * (the browser cannot import), so helpers are repeated inside them on purpose.
 */
import type { Page } from '@playwright/test';
import type { Box, Clip, Motion } from './analyse';

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Interactive elements and the leaf blocks that hold text, with their boxes in page coordinates. */
export function measureBoxes(
  page: Page,
): Promise<{ boxes: Box[]; scrollWidth: number; viewportWidth: number; wide: string[] }> {
  return page.evaluate((focusable) => {
    const name = (el: Element) => {
      const id = el.id ? `#${el.id}` : '';
      const test = el.getAttribute('data-test') ?? el.getAttribute('data-testid');
      const label = (el.getAttribute('aria-label') ?? (el.textContent ?? '').trim())
        .replace(/\s+/g, ' ')
        .slice(0, 30);
      return `${el.tagName.toLowerCase()}${id}${test ? `[${test}]` : ''}${label ? ` "${label}"` : ''}`;
    };
    // checkVisibility also knows what is not drawn though it has a box: the inside of a closed
    // <details> (content-visibility), a display: none ancestor, opacity 0.
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (
        el.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
          contentVisibilityAuto: true,
        }) &&
        r.width > 0 &&
        r.height > 0 &&
        !el.closest('[aria-hidden="true"]')
      );
    };
    const hasOwnText = (el: Element) =>
      [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0,
      );
    const interactive = new Set(document.querySelectorAll(focusable));
    const picked = [...document.body.querySelectorAll('*')]
      .filter((el) => shown(el) && (interactive.has(el) || (hasOwnText(el) && !el.closest(focusable))))
      .slice(0, 1500);
    const index = new Map(picked.map((el, i) => [el, i]));
    // A form control, its labels and its siblings share a group (see Box.group in analyse.ts).
    const groups = new Map<Element, string>();
    document.querySelectorAll('input, select, textarea').forEach((control, n) => {
      const key = `control-${n}`;
      groups.set(control, key);
      for (const label of (control as HTMLInputElement).labels ?? []) groups.set(label, key);
      for (const sibling of control.parentElement?.children ?? [])
        if (!groups.has(sibling)) groups.set(sibling, key);
    });
    const boxes = picked.map((el, i) => {
      const r = el.getBoundingClientRect();
      let parent = -1;
      for (let p = el.parentElement; p; p = p.parentElement)
        if (index.has(p)) {
          parent = index.get(p)!;
          break;
        }
      let pinned = false;
      for (let p: Element | null = el; p; p = p.parentElement) {
        const pos = getComputedStyle(p).position;
        if (pos === 'fixed' || pos === 'sticky') {
          pinned = true;
          break;
        }
      }
      const display = getComputedStyle(el).display;
      const inline =
        el.tagName === 'A' && display === 'inline' && !!el.parentElement && hasOwnText(el.parentElement);
      return {
        target: name(el),
        x: r.left + scrollX,
        y: r.top + scrollY,
        width: r.width,
        height: r.height,
        index: i,
        parent,
        inline,
        pinned,
        interactive: interactive.has(el),
        group: groups.get(el) ?? (el.parentElement ? groups.get(el.parentElement) : undefined),
      };
    });
    // What makes the page scroll sideways: the innermost shown elements past the right edge that are
    // not inside a container scrolling (or clipping) on its own.
    const clipsX = (e: Element) =>
      ['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(e).overflowX);
    const past = [...document.body.querySelectorAll('*')].filter((el) => {
      if (!shown(el) || el.getBoundingClientRect().right <= innerWidth + 1) return false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
        if (clipsX(p)) return false;
      return true;
    });
    const wide = past
      .filter((el) => !past.some((other) => other !== el && el.contains(other)))
      .slice(0, 3)
      .map((el) => `${name(el)} (right edge ${Math.round(el.getBoundingClientRect().right)} px)`);
    return { boxes, scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, wide };
  }, FOCUSABLE);
}

/** Elements that hide overflow while their content is bigger than they are. */
export function measureClips(page: Page): Promise<Clip[]> {
  return page.evaluate(() => {
    const out: Clip[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      const hides = (v: string) => v === 'hidden' || v === 'clip';
      if (!(hides(s.overflowX) || hides(s.overflowY) || s.textOverflow === 'ellipsis')) continue;
      // Text the user sees: a select's options are not laid out in it.
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('option, script, style').forEach((o) => o.remove());
      const text = (clone.textContent ?? '').trim();
      if (!text || el.clientWidth === 0 || el.clientHeight === 0) continue;
      if (!el.checkVisibility({ contentVisibilityAuto: true })) continue; // not drawn (a closed <details>)
      // Visually hidden text (screen-reader only, a 1px box) is hidden on purpose.
      if (el.clientWidth <= 1 || el.clientHeight <= 1) continue;
      out.push({
        target: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${text.replace(/\s+/g, ' ').slice(0, 30)}"`,
        text,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: hides(s.overflowY) ? el.scrollHeight : el.clientHeight,
        clientHeight: el.clientHeight,
      });
    }
    return out;
  });
}

/** Elements still animating or transitioning (call after emulateMedia({ reducedMotion: 'reduce' })). */
export function measureMotion(page: Page): Promise<Motion[]> {
  return page.evaluate(() => {
    const seconds = (v: string) =>
      Math.max(
        0,
        ...v
          .split(',')
          .map((t) => (t.trim().endsWith('ms') ? Number.parseFloat(t) / 1000 : Number.parseFloat(t)) || 0),
      );
    const out: Motion[] = [];
    for (const el of document.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      const animationSeconds = seconds(s.animationDuration);
      const transitionSeconds = seconds(s.transitionDuration);
      if ((s.animationName !== 'none' && animationSeconds > 0) || transitionSeconds > 0)
        out.push({
          target: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.classList[0] ? `.${el.classList[0]}` : ''}`,
          animation: s.animationName,
          animationSeconds,
          transitionSeconds,
        });
    }
    return out;
  });
}

/** WCAG 1.4.12's spacing, forced on every element: the user's own stylesheet in the test. */
export const TEXT_SPACING_CSS = `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }`;

/** Replaces every visible text node with its pseudo-locale form: accented letters, 40% longer. */
export function pseudoLocalisePage(page: Page, letters: Record<string, string>): Promise<number> {
  return page.evaluate((map) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let changed = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      const text = n.textContent ?? '';
      if (!parent || ['SCRIPT', 'STYLE', 'CODE', 'PRE', 'NOSCRIPT'].includes(parent.tagName)) continue;
      const count = text.replace(/\s/g, '').length;
      if (!count) continue;
      n.textContent = `[${text.replace(/[A-Za-z]/g, (c) => map[c] ?? c)}${' ~'.repeat(Math.max(1, Math.ceil((count * 0.4) / 2)))}]`;
      changed++;
    }
    return changed;
  }, letters);
}

/** How every focusable element looks without focus, in document order (taken before the walk). */
export function unfocusedLooks(page: Page): Promise<string[]> {
  return page.evaluate((focusable) => {
    (document.activeElement as HTMLElement | null)?.blur();
    return [...document.querySelectorAll(focusable)].map((e) => {
      const s = getComputedStyle(e);
      return [
        s.outlineStyle,
        s.outlineWidth,
        s.outlineColor,
        s.boxShadow,
        s.borderColor,
        s.backgroundColor,
        s.textDecorationLine,
        s.color,
      ].join('|');
    });
  }, FOCUSABLE);
}

/** The element that has focus now: its name, place in document order and how it looks. */
export function focusState(page: Page) {
  return page.evaluate((focusable) => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return undefined;
    const s = getComputedStyle(el);
    const id = el.id ? `#${el.id}` : '';
    const label = (el.getAttribute('aria-label') ?? (el.textContent ?? '').trim())
      .replace(/\s+/g, ' ')
      .slice(0, 30);
    return {
      target: `${el.tagName.toLowerCase()}${id}${label ? ` "${label}"` : ''}`,
      domIndex: [...document.querySelectorAll(focusable)].indexOf(el),
      look: [
        s.outlineStyle,
        s.outlineWidth,
        s.outlineColor,
        s.boxShadow,
        s.borderColor,
        s.backgroundColor,
        s.textDecorationLine,
        s.color,
      ].join('|'),
      positiveTabindex: Number(el.getAttribute('tabindex') ?? 0) > 0,
    };
  }, FOCUSABLE);
}
