// Unit tests for aiqa agents jira-story: the story Jira receives, and nothing sent without --send.
import { parseStory, storyFromBug, storyFromGap } from '@aiqa/ai-agents';
import { acceptanceCriteriaFrom, loadRecordings, startReplay, type ReplayServer } from '@aiqa/integrations';
import { ConfigError, parseEnv } from '@aiqa/shared';

import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileStory, storyDraftOf, storyTracker } from '../src/commands/jira-story';

const RECORDINGS = path.resolve(__dirname, '..', '..', 'integrations', 'recordings', 'jira');
let server: ReplayServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function env() {
  server = await startReplay(loadRecordings(RECORDINGS));
  return parseEnv({
    JIRA_BASE_URL: server.url,
    JIRA_EMAIL: 'tester@example.com',
    JIRA_API_TOKEN: 'fake-jira-token',
  });
}

const story = () =>
  storyFromBug({
    title: 'Cart badge keeps the old count after removing an item',
    steps: ['Add the backpack to the cart', 'Remove the backpack from the cart'],
    expected: 'The cart badge is gone',
    actual: 'The cart badge still shows 1',
  });

describe('aiqa agents jira-story', () => {
  it('writes the story as Jira takes it, with criteria the parser reads back from Jira', () => {
    const draft = storyDraftOf(story(), 'SHOP-20');
    expect(draft).toMatchObject({ linkTo: 'SHOP-20', labels: ['aiqa', 'from-bug'] });
    const text = `${draft.description}\n\n## Acceptance criteria\n\n${draft.acceptanceCriteria.join('\n\n')}`;
    const back = parseStory(acceptanceCriteriaFrom(text).join('\n\n'));
    expect(back.conditions[0]).toMatchObject({
      given: ['I add the backpack to the cart'],
      when: ['I remove the backpack from the cart'],
      outcome: ['the cart badge is gone'],
    });
  });

  it('prints the request and sends nothing without --send', async () => {
    const tracker = storyTracker({ link: 'SHOP-20' }, await env());
    const printed = await fileStory(tracker, story(), 'SHOP-20');
    expect(printed).toContain('POST');
    expect(printed).toContain('/rest/api/3/issue');
    expect(printed).not.toContain('fake-jira-token');
    expect(server!.received).toEqual([]);
  });

  it('files the story and links it with --send', async () => {
    const tracker = storyTracker({ project: 'SHOP', send: true }, await env());
    expect(await fileStory(tracker, story(), 'SHOP-20')).toBe(
      `filed as SHOP-21: ${server!.url}/browse/SHOP-21`,
    );
    expect(server!.received.map((r) => r.recording)).toEqual([
      'create a story',
      'link the story to the bug it came from',
    ]);
  });

  it('says what is missing before anything is sent', async () => {
    expect(() => storyTracker({}, parseEnv({}))).toThrow(/jira is not set up/);
    expect(() =>
      storyTracker(
        {},
        parseEnv({ JIRA_BASE_URL: 'https://x.atlassian.net', JIRA_EMAIL: 'a@b.co', JIRA_API_TOKEN: 't' }),
      ),
    ).toThrow(/--project SHOP/);
    expect(() => storyDraftOf(story(), 'not-a-key')).toThrow(ConfigError);
    const empty = storyFromGap(parseStory('Feature: X\n\n  Scenario: Only a start\n    Given a page'), [
      'AC1',
    ]);
    const tracker = storyTracker({ project: 'SHOP' }, await env());
    await expect(fileStory(tracker, empty)).rejects.toThrow(/no acceptance criteria/);
  });
});
