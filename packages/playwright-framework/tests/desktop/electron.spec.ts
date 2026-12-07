import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

// Driving a desktop app: Playwright starts Electron with the demo app (demo-apps/electron), reaches
// into the main process (evaluate), drives the window like a page, and clicks the application menu.
const APP = path.resolve(__dirname, '..', '..', 'demo-apps', 'electron');
const TAGS = { tag: ['@desktop', '@regression', '@team-platform'] };

let app: ElectronApplication;

test.beforeEach(async () => {
  app = await electron.launch({ args: [APP], env: { ...process.env, AIQA_ELECTRON_HIDDEN: '1' } });
});

test.afterEach(async () => {
  await app.close();
});

test('the main process and the window agree on what the app is', TAGS, async () => {
  const info = await app.evaluate(({ app: main }) => ({ name: main.getName(), ready: main.isReady() }));
  expect(info).toEqual({ name: 'aiqa-notes', ready: true });
  const window = await app.firstWindow();
  await expect(window).toHaveTitle('AIQA Notes');
  await expect(window.getByText(/^aiqa-notes 1\.0\.0, Electron \d+/)).toBeVisible();
});

test('notes go through the preload bridge to the main process and back', TAGS, async () => {
  const window = await app.firstWindow();
  const note = window.getByRole('textbox', { name: 'New note' });
  await note.fill('Check the release notes');
  await window.getByRole('button', { name: 'Add' }).click();
  await note.fill('Book the demo room');
  await note.press('Enter');
  await expect(window.getByRole('list', { name: 'Notes' }).getByRole('listitem')).toHaveText([
    'Check the release notes',
    'Book the demo room',
  ]);
  // The page cannot reach Node: only the three bridged calls exist.
  expect(await window.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
  // An empty note is refused in the main process, and the page says why.
  await window.getByRole('button', { name: 'Add' }).click();
  await expect(window.getByRole('alert')).toHaveText('A note needs some text.');
});

test('the application menu clears every note', TAGS, async () => {
  const window = await app.firstWindow();
  await window.getByRole('textbox', { name: 'New note' }).fill('Temporary');
  await window.getByRole('button', { name: 'Add' }).click();
  await expect(window.getByRole('listitem')).toHaveCount(1);
  // Menus are native, outside the page: click the item from the main process.
  await app.evaluate(({ Menu, BrowserWindow }) => {
    Menu.getApplicationMenu()!.getMenuItemById('clear')!.click(undefined, BrowserWindow.getAllWindows()[0]);
  });
  await expect(window.getByRole('listitem')).toHaveCount(0);
});
