// Unit tests for the tracker interface, through the in-memory tracker.
import { describe, expect, it } from 'vitest';
import { MemoryTracker, checkedTracker, type BugDraft } from '../src';

const bug: BugDraft = {
  title: 'Cart badge stays at 0 after adding a backpack',
  stepsToReproduce: ['Sign in as standard_user', 'Add the backpack to the cart'],
  expected: 'The cart badge shows 1',
  actual: 'The cart badge shows 0',
  severity: 'major',
  attachments: [{ fileName: 'trace.zip', contentType: 'application/zip', path: 'test-results/trace.zip' }],
  storyKey: 'SHOP-12',
};

function tracker(send: boolean) {
  const memory = new MemoryTracker({ send, project: 'SHOP' });
  memory.addStory({
    key: 'SHOP-12',
    title: 'Add products to the cart',
    acceptanceCriteria: ['The badge counts the items in the cart'],
    status: 'In Progress',
    url: 'https://tracker.example.test/browse/SHOP-12',
  });
  return { memory, adapter: checkedTracker(memory) };
}

describe('TrackerAdapter (through the memory tracker)', () => {
  it('reads a story, checked against the story schema', async () => {
    const { adapter } = tracker(false);
    await expect(adapter.readStory('SHOP-12')).resolves.toMatchObject({
      title: 'Add products to the cart',
      description: '',
    });
  });

  it('returns every write as a dry run until send is on', async () => {
    const { memory, adapter } = tracker(false);
    const created = await adapter.createBug(bug);
    expect(created.sent).toBe(false);
    expect(created).toMatchObject({ request: { method: 'POST', body: { title: bug.title, labels: [] } } });
    expect((await adapter.linkToStory('SHOP-99', 'SHOP-12')).sent).toBe(false);
    expect((await adapter.addComment('SHOP-12', 'Seen again')).sent).toBe(false);
    expect(memory.bugs.size + memory.links.length + memory.comments.length).toBe(0);
  });

  it('creates, links, comments and reads the state when send is on', async () => {
    const { memory, adapter } = tracker(true);
    const created = await adapter.createBug(bug);
    expect(created).toEqual({
      sent: true,
      status: 201,
      data: { key: 'SHOP-1', url: 'https://tracker.example.test/browse/SHOP-1' },
    });
    await adapter.linkToStory('SHOP-1', 'SHOP-12');
    await adapter.addComment('SHOP-1', 'Fails on Chromium and Firefox');
    expect(memory.links).toEqual([['SHOP-1', 'SHOP-12']]);
    await expect(adapter.issueState('SHOP-1')).resolves.toEqual({
      key: 'SHOP-1',
      status: 'Open',
      resolved: false,
    });
  });

  it('refuses a bug without steps, and keys that are neither Jira keys nor work item ids', async () => {
    const { adapter } = tracker(true);
    await expect(adapter.createBug({ ...bug, stepsToReproduce: [] })).rejects.toThrow(/stepsToReproduce/);
    await expect(adapter.readStory('shop 12')).rejects.toThrow(/issue key/);
    await expect(adapter.addComment('SHOP-12', '   ')).rejects.toThrow();
    await expect(adapter.issueState('123')).rejects.toThrow(/no issue 123/);
  });
});
