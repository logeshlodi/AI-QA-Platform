// Unit tests for pr-review-comment.mjs, which posts the review findings as a pull-request comment.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain ESM script with no type declarations
import { MARKER, commentBody, reviewFile, upsertComment } from '../pr-review-comment.mjs';

interface Call {
  method: string;
  url: string;
  body?: { body: string };
}

/** A GitHub API that holds the pull request's comments in memory. */
function github(comments: { id: number; body: string; user: { type: string } }[]) {
  const calls: Call[] = [];
  const fetch = async (
    url: string,
    init: { method: string; body?: string; headers: Record<string, string> },
  ) => {
    const body = init.body ? (JSON.parse(init.body) as { body: string }) : undefined;
    calls.push({ method: init.method, url, ...(body ? { body } : {}) });
    expect(init.headers.authorization).toBe('Bearer test-token');
    const json = init.method === 'GET' ? comments : { id: 99 };
    return { ok: true, status: 200, json: async () => json };
  };
  return { fetch, calls };
}

const base = { repo: 'logeshlodi/AI-QA-Platform', pr: '162', token: 'test-token' };

describe('PR review comment', () => {
  it('writes the review with its marker and the commit it read', () => {
    const body = commentBody('### Spec review: 1 finding(s)\n\n- 🔴 must · line 3', 'abcdef1234567');
    expect(body.startsWith(`${MARKER}\n### Spec review: 1 finding(s)`)).toBe(true);
    expect(body).toContain('at abcdef1');
    expect(commentBody(undefined)).toContain('no changed specs or page objects to review');
  });

  it('cuts a review too long for one comment', () => {
    expect(commentBody('x'.repeat(70_000)).length).toBeLessThanOrEqual(65_000);
  });

  it("writes the comment the first time, and leaves a person's comment alone", async () => {
    const api = github([{ id: 1, body: `${MARKER} quoted by a person`, user: { type: 'User' } }]);
    const result = await upsertComment({ ...base, body: `${MARKER}\nreview`, fetch: api.fetch });
    expect(result).toEqual({ action: 'created', id: 99 });
    expect(api.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'GET /repos/logeshlodi/AI-QA-Platform/issues/162/comments',
      'POST /repos/logeshlodi/AI-QA-Platform/issues/162/comments',
    ]);
  });

  it('edits the comment it wrote before', async () => {
    const api = github([{ id: 7, body: `${MARKER}\nold review`, user: { type: 'Bot' } }]);
    expect(await upsertComment({ ...base, body: `${MARKER}\nnew review`, fetch: api.fetch })).toEqual({
      action: 'updated',
      id: 7,
    });
    expect(api.calls[1]).toMatchObject({
      method: 'PATCH',
      body: { body: `${MARKER}\nnew review` },
    });
    expect(new URL(api.calls[1]!.url).pathname).toBe('/repos/logeshlodi/AI-QA-Platform/issues/comments/7');
  });

  it('sends nothing when the review has not changed', async () => {
    const api = github([{ id: 7, body: `${MARKER}\nsame`, user: { type: 'Bot' } }]);
    expect(await upsertComment({ ...base, body: `${MARKER}\nsame`, fetch: api.fetch })).toEqual({
      action: 'unchanged',
      id: 7,
    });
    expect(api.calls).toHaveLength(1);
  });

  it('refuses settings that are not a repository and a pull request number', async () => {
    const api = github([]);
    await expect(upsertComment({ ...base, repo: '../x', body: 'b', fetch: api.fetch })).rejects.toThrow(
      /owner\/name/,
    );
    await expect(upsertComment({ ...base, pr: '1;2', body: 'b', fetch: api.fetch })).rejects.toThrow(
      /number/,
    );
    await expect(upsertComment({ ...base, token: '', body: 'b', fetch: api.fetch })).rejects.toThrow(/TOKEN/);
    expect(api.calls).toEqual([]);
  });
});

describe('reviewFile', () => {
  const root = path.resolve('/work/repo');
  it('takes a Markdown file inside the checkout', () => {
    expect(reviewFile('reports/pr-review.md', root)).toBe(path.join(root, 'reports', 'pr-review.md'));
  });
  it('refuses a path outside the checkout, a file that is not Markdown, or none', () => {
    expect(reviewFile('../secrets.md', root)).toBeUndefined();
    expect(reviewFile('/etc/passwd.md', root)).toBeUndefined();
    expect(reviewFile('reports/pr-review.txt', root)).toBeUndefined();
    expect(reviewFile(undefined, root)).toBeUndefined();
  });
});
