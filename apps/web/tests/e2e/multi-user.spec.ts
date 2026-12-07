import { expect, type Browser, type Page, test } from '@playwright/test';
import { requirement } from '@aiqa/shared';
import { ChatPage } from './chat.page';
import { quarantinedIds, waitingRequestIds } from './quarantine';
import { ADMIN_STATE, VIEWER_STATE } from './users';

// Two people at once, each in their own browser context: a viewer asks the chat to quarantine a test
// and sends it to the admins; an admin, in another session, approves or refuses it in the admin area.
// Four eyes: the requester cannot approve, and an admin cannot approve their own request.
const TAGS = { tag: ['@multi-user', '@regression', '@team-platform'], annotation: requirement('WEB-4') };
const TEST_ID = 'cart-reload';

async function signedIn(browser: Browser, state: string): Promise<Page> {
  const context = await browser.newContext({ storageState: state });
  return context.newPage();
}

/** The admin area's waiting change for a test, as the admin sees it. */
const waiting = (admin: Page, testId: string) =>
  admin.getByRole('listitem', { name: new RegExp(`^Quarantine ${testId}, asked by`) });

/** Asks the chat for the change through the API, as the page does, and returns the sealed token. */
async function askThroughApi(page: Page, baseURL: string, question: string): Promise<string> {
  const answer = await page.request.post('/api/chat', {
    data: { messages: [{ role: 'user', content: question }] },
    headers: { Origin: baseURL },
  });
  const approval = (await answer.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { type: string; token?: string })
    .find((e) => e.type === 'approval');
  expect(approval?.token, 'the chat asked for a change').toBeTruthy();
  return approval!.token!;
}

test.describe('a change from the chat, decided by someone else', () => {
  test.describe.configure({ mode: 'serial' }); // one quarantine file, one waiting list

  test('a viewer sends it; an admin approves it in their own session', TAGS, async ({ browser }) => {
    const viewer = await signedIn(browser, VIEWER_STATE);
    const admin = await signedIn(browser, ADMIN_STATE);

    const chat = new ChatPage(viewer);
    await chat.open();
    await chat.ask(`Please quarantine ${TEST_ID}`);
    await chat.waitForAnswer();
    const card = chat.approvals();
    await expect(card.getByRole('button', { name: 'Approve' })).toBeDisabled();
    await card.getByRole('button', { name: 'Send to an admin' }).click();
    await expect(card.getByRole('status')).toHaveText(/^Sent to an admin/);
    expect(quarantinedIds()).not.toContain(TEST_ID);

    // The admin, at the same time in another session, sees who asked and decides.
    await admin.goto('/admin');
    const request = waiting(admin, TEST_ID);
    await expect(request).toContainText('Dashboard Viewer asks to quarantine');
    await request.getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByRole('status')).toHaveText('Approved: the test is quarantined.');
    const row = admin.getByRole('row', { name: new RegExp(TEST_ID) });
    await expect(row).toContainText('Dashboard Viewer');
    await expect(row).toContainText('Platform Admin');
    expect(quarantinedIds()).toContain(TEST_ID);
    expect(waitingRequestIds()).toHaveLength(0);

    // Put it back, so the other specs see the data set as seeded.
    await admin.getByRole('button', { name: `Release ${TEST_ID}` }).click();
    await expect(admin.getByRole('status')).toHaveText('The test is back in the gate.');
    expect(quarantinedIds()).not.toContain(TEST_ID);
    await viewer.context().close();
    await admin.context().close();
  });

  test('an admin cannot approve a change they asked for themselves', TAGS, async ({ browser, baseURL }) => {
    const admin = await signedIn(browser, ADMIN_STATE);
    await admin.goto('/chat');
    // API + UI: the request is made through the API, the decision in the page.
    const token = await askThroughApi(admin, baseURL!, `Please quarantine ${TEST_ID}`);
    const sent = await admin.request.post('/api/chat/request', {
      data: { token },
      headers: { Origin: baseURL! },
    });
    expect(await sent.json()).toMatchObject({ state: 'sent' });

    await admin.goto('/admin');
    await waiting(admin, TEST_ID).getByRole('button', { name: 'Approve' }).click();
    await expect(admin.getByRole('status')).toHaveText(
      'Not approved: someone other than the requester must approve a change.',
    );
    expect(quarantinedIds()).not.toContain(TEST_ID);
    await waiting(admin, TEST_ID).getByRole('button', { name: 'Refuse' }).click();
    await expect(admin.getByRole('status')).toHaveText('Refused: nothing was changed.');
    expect(waitingRequestIds()).toHaveLength(0);
    await admin.context().close();
  });

  test(
    'a request is sent through the API, refused in the page, and checked on disk',
    TAGS,
    async ({ browser, baseURL }) => {
      const viewer = await signedIn(browser, VIEWER_STATE);
      const admin = await signedIn(browser, ADMIN_STATE);
      await viewer.goto('/chat');
      const token = await askThroughApi(viewer, baseURL!, `Please quarantine ${TEST_ID}`);

      // Only the session the token was sealed for may send it.
      const stolen = await admin.request.post('/api/chat/request', {
        data: { token },
        headers: { Origin: baseURL! },
      });
      expect(stolen.status()).toBe(400);
      const sent = await viewer.request.post('/api/chat/request', {
        data: { token },
        headers: { Origin: baseURL! },
      });
      expect(await sent.json()).toMatchObject({ state: 'sent' });
      expect(waitingRequestIds()).toHaveLength(1);

      await admin.goto('/admin');
      await waiting(admin, TEST_ID).getByRole('button', { name: 'Refuse' }).click();
      await expect(admin.getByRole('status')).toHaveText('Refused: nothing was changed.');
      await expect(admin.getByText('No change is waiting.')).toBeVisible();
      expect(waitingRequestIds()).toHaveLength(0);
      expect(quarantinedIds()).not.toContain(TEST_ID);
      await viewer.context().close();
      await admin.context().close();
    },
  );
});
