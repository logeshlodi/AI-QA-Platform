// UX checks on the demo sites: findings already reviewed are listed in ux-known.json, so the test
// fails only on something new.
import { targetUrl } from '@aiqa/shared';
import {
  budgetFindings,
  checkAtWidth,
  checkContrast,
  checkEscapeCloses,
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
import type { Page } from '@playwright/test';
import { expect, test } from '../../src/fixtures';
import { LoginFlow } from '../../src/flows/login.flow';
import { LoginPage } from '../../src/pages/saucedemo/login.page';
import knownFindings from './ux-known.json';

// The ux project on the demo sites. They are not ours to fix, so what they get wrong today is
// reviewed and listed in ux-known.json with a reason; the test fails only on something new, and says
// when a listed finding has gone (a `ux-fixed` annotation) so the list can shrink.
const known: Known = knownFindings;
const TAGS = { tag: ['@ux', '@regression', '@team-storefront'] };

/** A screen of a demo site, and how to get to it from a fresh page. */
const SCREENS: { name: string; site: 'saucedemo' | 'todomvc'; open: (page: Page) => Promise<void> }[] = [
  {
    name: 'saucedemo login',
    site: 'saucedemo',
    open: async (page) => {
      await page.goto(targetUrl('saucedemo', '/'));
      await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
    },
  },
  {
    name: 'saucedemo products',
    site: 'saucedemo',
    open: async (page) => {
      await new LoginFlow(new LoginPage(page)).loginAs('standard');
      await expect(page.getByText('Products')).toBeVisible();
    },
  },
  {
    name: 'saucedemo cart',
    site: 'saucedemo',
    open: async (page) => {
      await new LoginFlow(new LoginPage(page)).loginAs('standard');
      await page.getByRole('button', { name: 'Add to cart' }).first().click();
      await page.getByTestId('shopping-cart-link').click();
      await expect(page.getByText('Your Cart')).toBeVisible();
    },
  },
  {
    name: 'todomvc',
    site: 'todomvc',
    open: async (page) => {
      await page.goto(targetUrl('todomvc', '/'));
      // TodoMVC keeps its todos in local storage: start from none each time the screen is opened.
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      const input = page.getByPlaceholder('What needs to be done?');
      for (const todo of ['Buy milk', 'Book the dentist', 'A much longer todo that has to wrap somewhere']) {
        await input.fill(todo);
        await input.press('Enter');
      }
      await page.getByTestId('todo-item').nth(2).waitFor(); // all three todos are in the list
    },
  },
];

for (const screen of SCREENS) {
  test.describe(screen.name, () => {
    test.use({
      targetName: screen.site,
      ...(screen.site === 'todomvc' ? { testIdAttribute: 'data-testid' } : {}),
    });

    test('works at 360, 768, 1280 and 1920 px', TAGS, async ({ page }, testInfo) => {
      await screen.open(page);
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
      await screen.open(page);
      const findings = [
        ...(await checkContrast(page, 'light')),
        ...(await checkContrast(page, 'dark')),
        ...(await checkReducedMotion(page)),
      ];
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
        await screen.open(page); // each screen's way in is itself the interaction: typing, clicking
        const vitals = await readVitals(page);
        await testInfo.attach('vitals', { body: JSON.stringify(vitals), contentType: 'application/json' });
        expect(await recordFindings(testInfo, budgetFindings(screen.name, vitals), known, ['budgets'])).toBe(
          '',
        );
      },
    );

    test('works by keyboard alone', TAGS, async ({ page }, testInfo) => {
      await screen.open(page);
      expect(await recordFindings(testInfo, await checkKeyboard(page), known, ['keyboard'])).toBe('');
    });

    test(
      'reflows at 320 px and at 200% zoom, with the user’s text spacing',
      TAGS,
      async ({ page }, testInfo) => {
        await screen.open(page);
        const findings = [...(await checkReflow(page)), ...(await checkZoom200(page))];
        await page.setViewportSize({ width: 1280, height: 800 });
        findings.push(...(await checkTextSpacing(page)));
        expect(await recordFindings(testInfo, findings, known, ['reflow', 'zoom-200', 'text-spacing'])).toBe(
          '',
        );
      },
    );

    test('survives translation and right-to-left', TAGS, async ({ page }, testInfo) => {
      await screen.open(page);
      const findings = await checkPseudoLocale(page);
      await screen.open(page);
      findings.push(...(await checkRightToLeft(page)));
      expect(await recordFindings(testInfo, findings, known, ['pseudo-locale', 'rtl'])).toBe('');
    });
  });
}

test('SauceDemo’s menu closes with Escape', TAGS, async ({ page }, testInfo) => {
  await SCREENS[1]!.open(page);
  const findings = await checkEscapeCloses(
    page,
    () => page.getByRole('button', { name: 'Open Menu' }).click(),
    page.getByText('All Items'), // an <a> with no href, so not a link to assistive tech
    'saucedemo menu',
  );
  expect(await recordFindings(testInfo, findings, known, ['escape'])).toBe('');
});
