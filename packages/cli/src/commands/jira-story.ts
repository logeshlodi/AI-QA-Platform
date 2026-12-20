// The story generator's CLI side (Phase 12, Sprint I6): a story written from a bug report or a
// coverage gap is printed, written as Markdown with --out, and, with --file jira, filed in Jira
// through the I1 adapter. Filing is a dry run (the request printed) unless --send.
import { storyCriteria, storyDescription, type DraftStory } from '@aiqa/ai-agents';
import {
  JiraTracker,
  allowedHosts,
  formatDryRun,
  integrationSettings,
  type StoryDraft,
} from '@aiqa/integrations';
import { ConfigError, type Env } from '@aiqa/shared';

const JIRA_KEY = /^([A-Z][A-Z0-9_]*)-\d+$/;

/** The Jira adapter a story is filed with, from the .env settings; a dry run unless send. */
export function storyTracker(
  options: { project?: string; link?: string; send?: boolean },
  env: Env,
  fetchImpl?: typeof fetch,
): JiraTracker {
  const settings = integrationSettings(env);
  if (!settings.jira)
    throw new ConfigError('jira is not set up: set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN in .env.');
  const project = options.project ?? JIRA_KEY.exec(options.link ?? '')?.[1];
  if (!project)
    throw new ConfigError(
      'jira: name the project the story goes to (--project SHOP), or the issue it links to (--link SHOP-12).',
    );
  return new JiraTracker(settings.jira, {
    allowedHosts: allowedHosts(settings),
    project,
    send: options.send,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}

/** The draft as Jira takes it: the narrative as the description, one criterion per scenario. */
export function storyDraftOf(story: DraftStory, linkTo?: string): StoryDraft {
  if (linkTo && !JIRA_KEY.test(linkTo))
    throw new ConfigError(`--link takes a Jira key like SHOP-12, not ${linkTo}.`);
  return {
    title: story.title,
    description: storyDescription(story),
    acceptanceCriteria: storyCriteria(story),
    labels: story.labels,
    ...(linkTo ? { linkTo } : {}),
  };
}

/** Files the story, or prints what would be sent. */
export async function fileStory(tracker: JiraTracker, story: DraftStory, linkTo?: string): Promise<string> {
  if (!story.scenarios.length) throw new ConfigError('The story has no acceptance criteria to file.');
  const outcome = await tracker.createStory(storyDraftOf(story, linkTo));
  if (!outcome.sent) return formatDryRun(outcome.request);
  return `filed as ${outcome.data.key}: ${outcome.data.url}`;
}
