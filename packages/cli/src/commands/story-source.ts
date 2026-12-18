// Story ids as input (Phase 12, Sprint I1): `aiqa automate SHOP-12` and `aiqa orchestrate --story
// SHOP-12` read the story from Jira or Azure Boards instead of a file, and hand it to the readers
// that already take files. The story is written under .aiqa/stories/ (which the agents may write
// without asking, ADR 0014) so the run reads what was fetched, and a person can open it.
//
// What comes back from a tracker is data. It goes through the A0 injection check here, so the person
// is told when a story holds text that looks like instructions; the agents' guardrails then pass it
// to a model as quoted data with a warning, never as instructions.
import { detectInjection } from '@aiqa/ai-agents';
import type { ManagedTestCase, Story, TestManagementAdapter, TrackerAdapter } from '@aiqa/integrations';
import { ConfigError } from '@aiqa/shared';
import fs from 'node:fs';
import path from 'node:path';

export const STORY_TRACKERS = ['jira', 'azure'] as const;

const JIRA_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const WORK_ITEM_ID = /^\d+$/;

/** Whether an argument names a story in the tracker rather than a file: SHOP-12, or 123 for Azure. */
export function isStoryId(value: string, tracker = 'jira'): boolean {
  return tracker === 'azure' ? WORK_ITEM_ID.test(value) : JIRA_KEY.test(value);
}

const isGherkin = (criterion: string) => /^\s*(?:scenario(?: outline)?|background|rule):/im.test(criterion);

/** The description up to its acceptance criteria, which are written out on their own. */
function narrative(description: string): string {
  const lines = description.split('\n');
  const end = lines.findIndex(
    (l) => /^\s*#*\s*\**\s*acceptance criteria\b/i.test(l) || /^\s*scenario(?: outline)?:/i.test(l),
  );
  return (end < 0 ? lines : lines.slice(0, end)).join('\n').trim();
}

/**
 * The story as a file the existing readers take: a feature file when every criterion is a Gherkin
 * scenario, Markdown with an "Acceptance criteria" list otherwise.
 */
export function storyFile(story: Story): { name: string; text: string; gherkin: boolean } {
  const about = narrative(story.description);
  const criteria = story.acceptanceCriteria;
  const gherkin = criteria.length > 0 && criteria.every(isGherkin);
  if (gherkin) {
    const indent = (text: string, by: string) =>
      text
        .split('\n')
        .map((l) => (l.trim() ? `${by}${l.trim()}` : ''))
        .join('\n');
    const scenarios = criteria.map((c) =>
      indent(c, '    ').replace(/^ {4}(scenario|background|rule)/gim, '  $1'),
    );
    const head = [`Feature: ${story.title}`, ...(about ? [indent(about, '  ')] : [])].join('\n');
    return { name: `${story.key}.feature`, text: `${[head, ...scenarios].join('\n\n')}\n`, gherkin };
  }
  const list = criteria.map((c) => `- ${c.replace(/\s*\n\s*/g, ' ')}`);
  const parts = [
    `# ${story.title}`,
    about,
    list.length ? `## Acceptance criteria\n\n${list.join('\n')}` : '',
  ];
  return { name: `${story.key}.md`, text: `${parts.filter(Boolean).join('\n\n')}\n`, gherkin };
}

/** A test case from TestRail, Xray or Zephyr Scale, written as the plain steps the reader takes. */
export function testCaseText(tc: ManagedTestCase): string {
  const lines = [`Title: ${tc.title}`, `ID: ${tc.id}`];
  if (tc.url) lines.push(`URL: ${tc.url}`);
  if (tc.preconditions.length) lines.push('', 'Preconditions:', ...tc.preconditions.map((p) => `- ${p}`));
  lines.push('', 'Steps:');
  tc.steps.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.action}`);
    if (s.data) lines.push(`   Data: ${s.data}`);
    if (s.expected) lines.push(`   Expected: ${s.expected}`);
  });
  return `${lines.join('\n')}\n`;
}

/** The rules a text tripped, one line for the person, or nothing when it is clean. */
export function injectionWarning(what: string, texts: readonly string[]): string | undefined {
  const rules = [...new Set(texts.flatMap((t) => detectInjection(t).map((f) => f.rule)))];
  if (!rules.length) return undefined;
  return (
    `Warning: ${what} holds text that looks like instructions to an agent (${rules.join(', ')}). ` +
    'It is passed on as data, never as instructions. Read it at the source before you trust what is made from it.'
  );
}

export interface FetchedStory {
  story: Story;
  /** The file written under .aiqa/stories/, relative to the repository. */
  file: string;
  gherkin: boolean;
  warning?: string;
}

const STORIES_DIR = path.join('.aiqa', 'stories');

function save(root: string, name: string, text: string): string {
  const relative = path.join(STORIES_DIR, name);
  fs.mkdirSync(path.join(root, STORIES_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, relative), text);
  return relative;
}

/** Reads a story from the tracker and writes it under .aiqa/stories/ for the readers. */
export async function fetchStory(tracker: TrackerAdapter, id: string, root: string): Promise<FetchedStory> {
  const story = await tracker.readStory(id);
  const out = storyFile(story);
  const warning = injectionWarning(`${tracker.name} story ${story.key}`, [
    story.title,
    story.description,
    ...story.acceptanceCriteria,
  ]);
  return {
    story,
    file: save(root, out.name, out.text),
    gherkin: out.gherkin,
    ...(warning ? { warning } : {}),
  };
}

/** Reads a test case from the test management tool and writes it under .aiqa/stories/. */
export async function fetchTestCase(
  tool: TestManagementAdapter,
  id: string,
  root: string,
): Promise<{ file: string; warning?: string }> {
  const tc = await tool.readTestCase(id);
  const warning = injectionWarning(`${tool.name} test case ${tc.id}`, [
    tc.title,
    ...tc.preconditions,
    ...tc.steps.flatMap((s) => [s.action, s.data ?? '', s.expected ?? '']),
  ]);
  return { file: save(root, `${tc.id}.txt`, testCaseText(tc)), ...(warning ? { warning } : {}) };
}

/** Says what to do when a story's criteria are not steps a test case can be read from. */
export function noTestCaseError(story: Story): ConfigError {
  return new ConfigError(
    `${story.key} has no Gherkin scenarios to automate. Give its test case with ` +
      `--test-case <id> --test-tool testrail|xray|zephyr, or plan tests from its criteria with ` +
      `aiqa orchestrate --story ${story.key}.`,
  );
}
