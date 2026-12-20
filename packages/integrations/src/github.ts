import { ConfigError } from '@aiqa/shared';
import { z } from 'zod';
import { IntegrationClient, type ClientOptions, type Outcome } from './http';
import type { ServiceSettings } from './settings';

/**
 * Pull requests on GitHub (Phase 12, I8): what `aiqa automate-approve --pr` opens once a person has
 * approved a generated spec. Only github.com's API is reached, with GITHUB_TOKEN; like every other
 * write here, opening one is a dry run unless the caller says send. Pushing the branch is git's.
 */
export const GITHUB_API = 'https://api.github.com';
/** GitHub refuses a pull request body longer than this. */
export const MAX_PR_BODY = 65_536;

export interface GitHubRepo {
  owner: string;
  repo: string;
}

/** The owner and name of a github.com repository from its remote URL (https or ssh form). */
export function githubRepoOf(remote: string): GitHubRepo {
  const trimmed = remote.trim();
  const match =
    /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      trimmed,
    );
  if (!match)
    throw new ConfigError(
      `--pr opens pull requests on github.com only; this repository's origin is ${trimmed}.`,
    );
  return { owner: match[1]!, repo: match[2]! };
}

/** github.com's API, with the token when there is one. A dry run needs none: it only prints. */
export function githubSettings(token?: string): ServiceSettings {
  return {
    name: 'github',
    baseUrl: new URL(GITHUB_API),
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    secrets: token ? [token] : [],
  };
}

export interface PullRequestInput extends GitHubRepo {
  /** The branch with the change, already pushed. */
  head: string;
  base: string;
  title: string;
  body: string;
  draft?: boolean;
}

const pullSchema = z.object({ number: z.number().int(), html_url: z.string().url() });
export type OpenedPull = z.infer<typeof pullSchema>;

/** A body GitHub takes: cut at its limit, saying so. */
export function pullBody(text: string): string {
  if (text.length <= MAX_PR_BODY) return text;
  const note = '\n\n…cut here: the whole evidence pack is in the case folder.';
  return text.slice(0, MAX_PR_BODY - note.length) + note;
}

export class GitHubPulls {
  private readonly client: IntegrationClient;

  constructor(token: string | undefined, options: Omit<ClientOptions, 'allowedHosts'>) {
    if (options.send && !token)
      throw new ConfigError(
        'Opening a pull request needs GITHUB_TOKEN: a token that may write pull requests.',
      );
    this.client = new IntegrationClient(githubSettings(token), {
      ...options,
      allowedHosts: [new URL(GITHUB_API).host],
    });
  }

  /** Opens the pull request, or returns the request that would open it. */
  open(input: PullRequestInput): Promise<Outcome<OpenedPull>> {
    return this.client.request(
      {
        method: 'POST',
        path: `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls`,
        body: {
          title: input.title,
          head: input.head,
          base: input.base,
          body: pullBody(input.body),
          ...(input.draft ? { draft: true } : {}),
        },
      },
      pullSchema,
    );
  }
}
