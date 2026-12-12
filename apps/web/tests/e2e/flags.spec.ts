import { expect, test, type Browser } from '@playwright/test';
import { requirement } from '@aiqa/shared';
import { ADMIN_STATE, VIEWER_STATE } from './users';

/**
 * The overview's A/B test, seen by two people, on the fixture flags file (tests/fixtures/seed.ts):
 * the flag is on, the split sends nobody to the new wording, and the admin is targeted into it. So
 * the viewer must see today's line and the admin the new one, each the same on every visit. How
 * people spread across a real split is a unit test (tests/flags.test.ts): a browser adds nothing there.
 */
const LINES = {
  control: 'The latest run of each suite, and what needs a look.',
  'action-first': 'What failed, what is flaky, and what to look at next.',
} as const;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function ledeSeenBy(browser: Browser, storageState: string, baseURL: string | undefined) {
  const context = await browser.newContext({ storageState, baseURL });
  const page = await context.newPage();
  // Either wording, found by its text; the variant it says it is comes from its data-variant.
  const lede = page.getByText(new RegExp(`^(${Object.values(LINES).map(escape).join('|')})$`));
  const seen: { variant: string | null; text: string }[] = [];
  try {
    // Three visits: a variant that changed between requests would show up here.
    for (let visit = 0; visit < 3; visit++) {
      await page.goto('/');
      await expect(lede).toBeVisible();
      seen.push({ variant: await lede.getAttribute('data-variant'), text: (await lede.innerText()).trim() });
    }
  } finally {
    await context.close();
  }
  return seen;
}

test.describe(
  'the overview A/B test',
  { tag: ['@web', '@flags', '@regression', '@team-platform'], annotation: requirement('WEB-6') },
  () => {
    test('the viewer, in no target and outside the 0 % split, sees the control every time', async ({
      browser,
      baseURL,
    }) => {
      const seen = await ledeSeenBy(browser, VIEWER_STATE, baseURL);
      expect(seen).toEqual(Array(3).fill({ variant: 'control', text: LINES.control }));
    });

    test('the admin, targeted by e-mail, sees the new wording every time', async ({ browser, baseURL }) => {
      const seen = await ledeSeenBy(browser, ADMIN_STATE, baseURL);
      expect(seen).toEqual(Array(3).fill({ variant: 'action-first', text: LINES['action-first'] }));
    });
  },
);
