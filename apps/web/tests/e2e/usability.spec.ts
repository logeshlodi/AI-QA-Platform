// Nielsen's ten usability heuristics on every screen of the web app: checkable ones fail the test,
// model advice is attached.
import { expect, test, type Page } from '@playwright/test';
import {
  chooseModel,
  reviewUsability,
  usabilityAcrossScreens,
  type UsabilityFinding,
  type UsabilityReview,
  type UsabilityScreen,
} from '@aiqa/ai-agents';
import { parseEnv, requirement } from '@aiqa/shared';

/**
 * Nielsen's ten heuristics on the web app, signed in as the viewer (packages/ai-agents/src/usability).
 * The rules check what a machine can check for sure, such as the navigation saying where you are, one
 * heading per screen, a tab title, and link names that make sense alone, and any rule finding fails
 * the test. A model then reviews each screen's accessibility snapshot against all ten heuristics; its
 * findings are advice, attached for a person to read, and never fail the run, because taste is not a
 * test oracle. CI uses the stub model (tests/fixtures/model-stub.ts); USABILITY_MODEL_URL,
 * USABILITY_MODEL and USABILITY_MODEL_KEY point the review at a real one.
 */
const SCREENS = ['/', '/runs', '/runs/ui-08', '/trends', '/kpis', '/flaky', '/heals', '/agents', '/chat'];

const model = chooseModel(
  parseEnv({
    AGENT_PROVIDER: 'openai-compatible',
    AGENT_BASE_URL: process.env.USABILITY_MODEL_URL ?? 'http://localhost:3299/v1',
    AGENT_MODEL: process.env.USABILITY_MODEL ?? 'stub',
    AGENT_API_KEY: process.env.USABILITY_MODEL_KEY ?? 'test-only-not-a-key',
  }),
);

/** What the heuristics need from the screen in front of the viewer. */
async function readScreen(page: Page): Promise<UsabilityScreen> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const hasNav = (await nav.count()) > 0;
  const headings = await page.getByRole('heading').evaluateAll((elements) =>
    elements.map((e) => ({
      level: Number(e.getAttribute('aria-level') ?? e.tagName.slice(1)),
      text: (e.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
  const navCurrent = hasNav
    ? await nav
        .getByRole('link')
        .evaluateAll((links) =>
          links
            .filter((l) => l.getAttribute('aria-current') === 'page')
            .map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()),
        )
    : [];
  const named = (role: 'link' | 'button') =>
    page.getByRole(role).evaluateAll(
      (elements, kind) =>
        elements
          .filter((e) => (e as HTMLElement).checkVisibility())
          .map((e) => ({
            kind,
            name: (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim(),
          })),
      role,
    );
  const controls = [...(await named('link')), ...(await named('button'))];
  const parts = [hasNav ? await nav.ariaSnapshot() : '', await page.getByRole('main').ariaSnapshot()];
  return {
    path: new URL(page.url()).pathname,
    title: await page.title(),
    headings,
    navCurrent,
    hasNav,
    controls,
    snapshot: parts.filter(Boolean).join('\n'),
  };
}

const describe = (f: UsabilityFinding) =>
  `${f.path} [${f.heuristic}, severity ${f.severity}]: ${f.finding} ${f.suggestion}`;

test.describe(
  'usability heuristics',
  { tag: ['@web', '@usability', '@ai', '@regression', '@team-platform'], annotation: requirement('WEB-8') },
  () => {
    test('every screen passes the checkable heuristics, and the model review comes back as advice', async ({
      page,
    }, testInfo) => {
      test.setTimeout(SCREENS.length * 30_000);
      const screens: UsabilityScreen[] = [];
      const reviews: UsabilityReview[] = [];
      for (const path of SCREENS) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const screen = await readScreen(page);
        screens.push(screen);
        reviews.push(await reviewUsability(screen, { model, timeoutMs: 20_000 }));
      }

      const faults = [...reviews.flatMap((r) => r.rules), ...usabilityAcrossScreens(screens)];
      const advice = reviews.flatMap((r) => r.advice);
      await testInfo.attach('usability.json', {
        body: JSON.stringify({ model: model.label, faults, advice, reviews }, null, 2),
        contentType: 'application/json',
      });
      expect(faults.map(describe), 'what the checkable heuristics found').toEqual([]);
      // The advice is not judged, but a review that never reached the model checked only the rules.
      const unanswered = reviews.filter((r) => r.source !== 'model').map((r) => `${r.path}: ${r.reason}`);
      expect(unanswered, 'screens the model did not review').toEqual([]);
    });
  },
);
