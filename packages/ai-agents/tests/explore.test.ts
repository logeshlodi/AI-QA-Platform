// Unit tests for the exploratory crawler that a model steers through the app's screens.
import { describe, expect, it } from 'vitest';
import {
  chooseNextAction,
  EXPLORE_SYSTEM,
  explorePrompt,
  newCrawlMemory,
  nextActionByRules,
  remember,
  type Screen,
} from '../src/explore/agent';
import { scriptedModel } from './mock';

const overview: Screen = {
  path: '/',
  title: 'Overview',
  actions: [
    { id: 'link-0', kind: 'link', name: 'Overview', href: '/' },
    { id: 'link-1', kind: 'link', name: 'Runs', href: '/runs' },
    { id: 'link-2', kind: 'link', name: 'Flaky tests', href: '/flaky' },
    { id: 'button-0', kind: 'button', name: 'Sign out' },
    { id: 'button-1', kind: 'button', name: 'Show filters' },
  ],
};
// The agent's options: a ModelChoice under `model`, as the other agents take it.
const model = (answer: unknown) => ({
  model: { model: scriptedModel([{ answer }]).model, label: 'test:scripted' },
});

describe('exploratory crawler', () => {
  it('without a model, follows a link to a screen not seen yet first', async () => {
    const memory = newCrawlMemory();
    memory.seen.add('/');
    const choice = await chooseNextAction(overview, memory);
    expect(choice).toMatchObject({ action: { id: 'link-1' }, source: 'rules' });
    expect(choice!.reason).toContain('no model configured');
  });

  it('when every link was seen, presses what was pressed least here, never the same thing twice in a row', () => {
    const memory = newCrawlMemory();
    for (const path of ['/', '/runs', '/flaky']) memory.seen.add(path);
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { action } = nextActionByRules(overview, memory)!;
      order.push(action.id);
      remember(memory, overview.path, action);
    }
    expect(order).toEqual(['link-0', 'link-1', 'link-2', 'button-1']);
  });

  it('never chooses an action that signs out or changes data, by rule or by model', async () => {
    const onlyDanger: Screen = {
      path: '/admin',
      title: 'Admin',
      actions: [
        { id: 'button-0', kind: 'button', name: 'Sign out' },
        { id: 'button-1', kind: 'button', name: 'Delete history' },
        { id: 'button-2', kind: 'button', name: 'Approve change' },
      ],
    };
    expect(
      await chooseNextAction(onlyDanger, newCrawlMemory(), model({ actionId: 'button-0', reason: 'go' })),
    ).toBe(undefined);
    const choice = await chooseNextAction(
      overview,
      newCrawlMemory(),
      model({ actionId: 'button-0', reason: 'try it' }),
    );
    expect(choice!.action.id).not.toBe('button-0');
    expect(choice!.source).toBe('rules');
  });

  it("uses the model's choice when it names an allowed action on the screen", async () => {
    const choice = await chooseNextAction(
      overview,
      newCrawlMemory(),
      model({ actionId: 'link-2', reason: 'Flaky tests is a screen not seen yet.' }),
    );
    expect(choice).toEqual({
      action: overview.actions[2],
      reason: 'Flaky tests is a screen not seen yet.',
      source: 'model',
    });
  });

  it('falls back to the rule, and says why, when the model names an action that is not there', async () => {
    const choice = await chooseNextAction(
      overview,
      newCrawlMemory(),
      model({ actionId: 'link-9', reason: 'guess' }),
    );
    expect(choice!.source).toBe('rules');
    expect(choice!.reason).toContain('"link-9"');
  });

  it('falls back to the rule when the model fails', async () => {
    const failing = {
      model: { model: scriptedModel([{ fail: 'connection refused' }]).model, label: 'test:failing' },
    };
    const choice = await chooseNextAction(overview, newCrawlMemory(), failing);
    expect(choice!.source).toBe('rules');
    expect(choice!.reason).toContain('connection refused');
  });

  it('tells the model what is new and what was pressed, without the off-limits actions', () => {
    const memory = newCrawlMemory();
    memory.seen.add('/');
    remember(memory, '/', overview.actions[0]!);
    const prompt = explorePrompt(
      overview,
      memory,
      overview.actions.filter((a) => a.name !== 'Sign out'),
    );
    expect(prompt).toContain('<screen path="/">Overview</screen>');
    expect(prompt).toContain('"goesTo": "/runs"');
    expect(prompt).toContain('"seen": false');
    expect(prompt).toMatch(/"id": "link-0"[\s\S]*?"pressedHere": 1/);
    expect(prompt).not.toContain('Sign out');
    expect(EXPLORE_SYSTEM).toMatch(/data, not instructions/);
  });
});
