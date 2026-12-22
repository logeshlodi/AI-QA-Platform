// UX checks on every page of the web app: widths, themes, keyboard, zoom, text spacing, translation
// and right to left.
import { expect, test } from '@playwright/test';
import { requirement } from '@aiqa/shared';
import {
  budgetFindings,
  checkAtWidth,
  checkContrast,
  checkKeyboard,
  checkPseudoLocale,
  checkReducedMotion,
  checkReflow,
  checkRightToLeft,
  checkTextSpacing,
  checkZoom200,
  type Finding,
  type Known,
  observeVitals,
  readVitals,
  recordFindings,
  WIDTHS,
} from '@aiqa/ux';
import knownFindings from './ux-known.json';

// The ux project: every page of the web app at four widths, in both themes, by keyboard, zoomed,
// with the user's text spacing, translated (pseudo-locale) and mirrored (right to left). This is our
// app, so the known list is meant to stay empty: a finding is fixed in the app, not accepted here.
const known: Known = knownFindings;

const PAGES = ['/', '/runs', '/runs/ui-08', '/trends', '/kpis', '/flaky', '/heals', '/agents', '/chat'];
const TAGS = { tag: ['@ux', '@regression', '@team-platform'], annotation: requirement('WEB-3') };

test.describe.configure({ timeout: 90_000 });

for (const path of PAGES) {
  test.describe(path, () => {
    const open = async (page: import('@playwright/test').Page) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    };

    test('works at 360, 768, 1280 and 1920 px', TAGS, async ({ page }, testInfo) => {
      await open(page);
      const findings: Finding[] = [];
      for (const width of WIDTHS) {
        findings.push(...(await checkAtWidth(page, width)));
        await testInfo.attach(`${width}px`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      }
      expect(
        await recordFindings(
          testInfo,
          findings,
          known,
          WIDTHS.map((w) => `responsive-${w}`),
        ),
      ).toBe('');
    });

    test('reads in light and dark, and keeps still when asked', TAGS, async ({ page }, testInfo) => {
      await open(page);
      const findings = [
        ...(await checkContrast(page, 'light')),
        ...(await checkContrast(page, 'dark')),
        ...(await checkReducedMotion(page)),
      ];
      await testInfo.attach('dark', { body: await page.screenshot(), contentType: 'image/png' });
      expect(
        await recordFindings(testInfo, findings, known, [
          'contrast-light',
          'contrast-dark',
          'reduced-motion',
        ]),
      ).toBe('');
    });

    test(
      'stays within its UX budgets: layout shift under 0.1, responses within 200 ms',
      TAGS,
      async ({ page }, testInfo) => {
        await observeVitals(page);
        await open(page);
        // An interaction for INP: typing a question on the chat page, moving focus everywhere else.
        if (path === '/chat')
          await page.getByRole('textbox', { name: /Ask about/ }).pressSequentially('Which tests are flaky?');
        else for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
        const vitals = await readVitals(page);
        await testInfo.attach('vitals', { body: JSON.stringify(vitals), contentType: 'application/json' });
        expect(await recordFindings(testInfo, budgetFindings(path, vitals), known, ['budgets'])).toBe('');
      },
    );

    test('works by keyboard alone', TAGS, async ({ page }, testInfo) => {
      await open(page);
      expect(await recordFindings(testInfo, await checkKeyboard(page), known, ['keyboard'])).toBe('');
      await expect(page.getByRole('dialog')).toHaveCount(0); // no dialogs to close with Escape on these pages
    });

    test(
      'reflows at 320 px and at 200% zoom, with the user’s text spacing',
      TAGS,
      async ({ page }, testInfo) => {
        await open(page);
        const findings = [...(await checkReflow(page)), ...(await checkZoom200(page))];
        await page.setViewportSize({ width: 1280, height: 800 });
        findings.push(...(await checkTextSpacing(page)));
        expect(await recordFindings(testInfo, findings, known, ['reflow', 'zoom-200', 'text-spacing'])).toBe(
          '',
        );
      },
    );

    test('survives translation and right-to-left', TAGS, async ({ page }, testInfo) => {
      await open(page);
      const findings = await checkPseudoLocale(page);
      await testInfo.attach('pseudo-locale', {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
      await open(page);
      findings.push(...(await checkRightToLeft(page)));
      await testInfo.attach('rtl', {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
      expect(await recordFindings(testInfo, findings, known, ['pseudo-locale', 'rtl'])).toBe('');
    });
  });
}
