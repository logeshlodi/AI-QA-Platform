import { describe, expect, it } from 'vitest';
import { GitHubPulls, githubRepoOf, MAX_PR_BODY, pullBody } from '../src';

// GitHub pull requests for aiqa automate-approve --pr (Phase 12, I8): github.com only, a dry run
// unless sent, and the token never printed. The fetch is a stand-in, so nothing reaches GitHub.

describe('githubRepoOf', () => {
  it('reads the owner and name from an https or ssh remote', () => {
    for (const remote of [
      'https://github.com/someone/shop-tests.git',
      'https://github.com/someone/shop-tests',
      'https://user@github.com/someone/shop-tests.git',
      'git@github.com:someone/shop-tests.git',
      'ssh://git@github.com/someone/shop-tests.git',
    ])
      expect(githubRepoOf(remote)).toEqual({ owner: 'someone', repo: 'shop-tests' });
  });

  it('refuses a remote that is not on github.com', () => {
    expect(() => githubRepoOf('https://gitlab.com/someone/shop-tests.git')).toThrow(/github.com only/);
    expect(() => githubRepoOf('https://github.com.evil.example/someone/x.git')).toThrow(/github.com only/);
  });
});

describe('GitHubPulls', () => {
  const input = {
    owner: 'someone',
    repo: 'shop-tests',
    head: 'automate/sd-101',
    base: 'main',
    title: 'T',
    body: 'B',
  };

  it('returns the request as a dry run, with the token masked', async () => {
    const outcome = await new GitHubPulls('test-only-github-token', {}).open(input);
    expect(outcome.sent).toBe(false);
    if (outcome.sent) return;
    expect(outcome.request).toMatchObject({
      service: 'github',
      method: 'POST',
      url: 'https://api.github.com/repos/someone/shop-tests/pulls',
      body: { title: 'T', head: 'automate/sd-101', base: 'main', body: 'B' },
    });
    expect(outcome.request.headers.authorization).toBe('***');
    expect(JSON.stringify(outcome.request)).not.toContain('test-only-github-token');
  });

  it('needs a token to send, and names GitHub when it answers with an error', async () => {
    expect(() => new GitHubPulls(undefined, { send: true })).toThrow(/GITHUB_TOKEN/);
    const refused = (async () =>
      new Response('{"message":"A pull request already exists"}', {
        status: 422,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    await expect(new GitHubPulls('t0ken-value', { send: true, fetch: refused }).open(input)).rejects.toThrow(
      /github: POST \/repos\/someone\/shop-tests\/pulls answered 422: .*already exists/,
    );
  });

  it('cuts a body longer than GitHub takes, and says so', () => {
    expect(pullBody('short')).toBe('short');
    const cut = pullBody('x'.repeat(MAX_PR_BODY + 10));
    expect(cut).toHaveLength(MAX_PR_BODY);
    expect(cut).toMatch(/cut here: the whole evidence pack is in the case folder\.$/);
  });
});
