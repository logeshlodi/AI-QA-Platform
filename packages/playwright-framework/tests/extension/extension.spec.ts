import path from 'node:path';
import { chromium, expect, test as base, type BrowserContext, type Worker } from '@playwright/test';

// Testing a browser extension (demo-apps/extension, Manifest V3): Chromium starts with it loaded, a
// page on a fake site gets the content script, and the popup is opened as a page by the extension's id.
const EXTENSION = path.resolve(__dirname, '..', '..', 'demo-apps', 'extension');
const SITE = 'https://articles.example.test';
const TAGS = { tag: ['@extension', '@regression', '@team-platform'] };

/** The one chrome.* call the spec makes, typed here rather than with @types/chrome. */
type ChromeTabs = { tabs: { query: (q: { url: string }) => Promise<{ id?: number }[]> } };

const LONG = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
// 88 words: a two-word heading, a six-word paragraph and an 80-word one.
const ARTICLE = `<!doctype html><html lang="en"><head><title>Article</title></head><body>
<h1>An article</h1><p>A short paragraph of six words.</p><p>${LONG}</p></body></html>`;

const test = base.extend<{ context: BrowserContext; worker: Worker; extensionId: string }>({
  // Extensions need a persistent context, and the "chromium" channel to load in headless mode.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    // The fake site never touches the network.
    await context.route(`${SITE}/**`, (route) => route.fulfill({ contentType: 'text/html', body: ARTICLE }));
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },
});

test('the content script counts the words and marks the long paragraph', TAGS, async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${SITE}/one`);
  await expect(page.locator('body')).toHaveAttribute('data-aiqa-words', '88');
  // eslint-disable-next-line playwright/no-raw-locators -- the extension marks paragraphs with a data attribute
  await expect(page.locator('p[data-aiqa-long="true"]')).toHaveCount(1);
});

test(
  'the popup shows the count of the page it is opened for',
  TAGS,
  async ({ context, worker, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`${SITE}/two`);
    await expect(page.locator('body')).toHaveAttribute('data-aiqa-words', '88');
    // The page's tab id, from the extension's own service worker (where the chrome.* APIs are).
    const tabId = await worker.evaluate(async (url) => {
      const api = (globalThis as unknown as { chrome: ChromeTabs }).chrome;
      return (await api.tabs.query({ url }))[0]?.id;
    }, `${SITE}/two`);
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
    await expect(popup.getByRole('status')).toHaveText('88 words, 1 long paragraph');
  },
);

test(
  'a new threshold is checked, saved, and used on the next page',
  TAGS,
  async ({ context, extensionId }) => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const threshold = popup.getByRole('spinbutton', { name: /Mark paragraphs longer than/ });
    await expect(threshold).toHaveValue('60');
    await threshold.fill('5');
    await popup.getByRole('button', { name: 'Save' }).click();
    await expect(popup.getByRole('status')).toHaveText(
      'The threshold must be a whole number from 10 to 500.',
    );
    await threshold.fill('100');
    await popup.getByRole('button', { name: 'Save' }).click();
    await expect(popup.getByRole('status')).toHaveText(/^Saved: paragraphs over 100 words/);
    const page = await context.newPage();
    await page.goto(`${SITE}/three`);
    await expect(page.locator('body')).toHaveAttribute('data-aiqa-words', '88');
    // eslint-disable-next-line playwright/no-raw-locators -- the extension marks paragraphs with a data attribute
    await expect(page.locator('p[data-aiqa-long="true"]')).toHaveCount(0);
  },
);
