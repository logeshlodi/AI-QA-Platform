// A model-led exploratory crawl of the web app as the viewer, failing on page errors, server errors
// or broken links.
import { expect, test, type Page } from '@playwright/test';
import {
  chooseModel,
  chooseNextAction,
  newCrawlMemory,
  remember,
  type CrawlChoice,
  type Screen,
  type ScreenAction,
} from '@aiqa/ai-agents';
import { parseEnv, requirement } from '@aiqa/shared';

/**
 * The exploratory crawler on the web app, signed in as the viewer: a model chooses each next press
 * to reach screens nobody has seen (packages/ai-agents/src/explore), and the spec watches for what a
 * person would call broken: an uncaught page error, a server error, an in-app link to "Not found",
 * or a screen without its heading. CI uses the stub model, a fixed policy behind the same
 * OpenAI-compatible endpoint (tests/fixtures/model-stub.ts); EXPLORE_MODEL_URL, EXPLORE_MODEL and
 * EXPLORE_MODEL_KEY point it at a real one. With no answer from either, the coverage rule chooses.
 */
const STEPS = Number(process.env.AIQA_EXPLORE_STEPS ?? 25);

const model = chooseModel(
  parseEnv({
    AGENT_PROVIDER: 'openai-compatible',
    AGENT_BASE_URL: process.env.EXPLORE_MODEL_URL ?? 'http://localhost:3299/v1',
    AGENT_MODEL: process.env.EXPLORE_MODEL ?? 'stub',
    AGENT_API_KEY: process.env.EXPLORE_MODEL_KEY ?? 'test-only-not-a-key',
  }),
);

/** What can be pressed on the screen now: visible links inside the app, and visible buttons. */
async function readScreen(page: Page): Promise<Screen> {
  const origin = new URL(page.url()).origin;
  const read = (role: 'link' | 'button') =>
    page.getByRole(role).evaluateAll(
      (elements, base) =>
        elements
          .filter((e) => (e as HTMLElement).checkVisibility())
          .map((e) => {
            const name = (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim();
            const raw = e.getAttribute('href');
            const url = raw === null ? undefined : new URL(raw, base);
            return {
              name,
              href: url && url.origin === base ? url.pathname + url.search : (raw ?? undefined),
            };
          }),
      origin,
    );
  const links = (await read('link')).filter((l) => l.name && l.href?.startsWith('/'));
  const buttons = (await read('button')).filter((b) => b.name);
  const actions: ScreenAction[] = [
    ...links.map((l, i) => ({ id: `link-${i}`, kind: 'link' as const, name: l.name, href: l.href })),
    ...buttons.map((b, i) => ({ id: `button-${i}`, kind: 'button' as const, name: b.name })),
  ];
  const url = new URL(page.url());
  return { path: url.pathname + url.search, title: await page.title(), actions };
}

async function press(page: Page, action: ScreenAction): Promise<boolean> {
  const target = page.getByRole(action.kind, { name: action.name, exact: true }).first();
  return target.click({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );
}

test.describe(
  'the exploratory crawler',
  { tag: ['@web', '@exploratory', '@ai', '@regression', '@team-platform'], annotation: requirement('WEB-7') },
  () => {
    test('a model-led crawl finds no page errors, server errors, broken links or headless screens', async ({
      page,
    }, testInfo) => {
      test.setTimeout(STEPS * 10_000);
      const memory = newCrawlMemory();
      const problems: string[] = [];
      const log: string[] = [`model: ${model.label}`];
      const choices: CrawlChoice[] = [];
      page.on('pageerror', (error) => problems.push(`page error on ${page.url()}: ${error.message}`));
      page.on('response', (response) => {
        if (response.status() >= 500 && response.url().startsWith(new URL(page.url()).origin))
          problems.push(`${response.status()} from ${response.url()}`);
      });

      await page.goto('/');
      for (let step = 1; step <= STEPS; step++) {
        await page.waitForLoadState('domcontentloaded');
        const screen = await readScreen(page);
        memory.seen.add(new URL(page.url()).pathname);
        const heading = await page
          .getByRole('heading', { level: 1 })
          .first()
          .textContent()
          .catch(() => null);
        if (!heading) problems.push(`${screen.path} shows no page heading`);
        if (heading?.trim() === 'Not found')
          problems.push(`${screen.path} is "Not found", reached from the app`);

        const choice = await chooseNextAction(screen, memory, { model, timeoutMs: 20_000 });
        if (!choice) {
          log.push(`${step}: nothing allowed to press on ${screen.path}; back to the overview`);
          await page.goto('/');
          continue;
        }
        choices.push(choice);
        remember(memory, screen.path, choice.action);
        const pressed = await press(page, choice.action);
        log.push(
          `${step}: ${pressed ? 'pressed' : 'could not press'} ${choice.action.kind} "${choice.action.name}" on ` +
            `${screen.path} (${choice.source}: ${choice.reason})`,
        );
      }

      await testInfo.attach('crawl.txt', {
        body: [
          ...log,
          '',
          `screens seen: ${[...memory.seen].sort((a, b) => a.localeCompare(b)).join(', ')}`,
          '',
          ...problems,
        ].join('\n'),
        contentType: 'text/plain',
      });
      expect(problems, 'what the crawl found broken').toEqual([]);
      // A crawl that never left the first screen, or that the model never steered, proves nothing.
      expect(memory.seen.size, `screens seen: ${[...memory.seen].join(', ')}`).toBeGreaterThanOrEqual(5);
      expect(
        choices.some((c) => c.source === 'model'),
        'at least one press chosen by the model',
      ).toBe(true);
    });
  },
);
