#!/usr/bin/env node
// Keeps one comment on a pull request up to date with the spec review (Phase 12, Sprint I6). The
// pr-review workflow runs `aiqa agents review --no-model --markdown <file>` on the pull request's
// changes, then this script edits the comment it wrote before, found by a hidden marker, or writes
// it the first time. Only the GitHub REST API and the workflow's own token are used.
//
//   node scripts/pr-review-comment.mjs <review.md>
//
// Reads GITHUB_TOKEN, GITHUB_REPOSITORY (owner/name), PR_NUMBER and HEAD_SHA from the environment.
// With no review file (no spec or page object changed), the comment says so.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MARKER = '<!-- aiqa-pr-review -->';
const API = 'https://api.github.com';
const MAX_BODY = 65_000;

/** The comment's text: the marker, the review (or that nothing was reviewed), and the commit it read. */
export function commentBody(markdown, sha) {
  const review = markdown?.trim() || '### Spec review: no changed specs or page objects to review';
  const footer = `\n\n<sub>Rules only, no model (aiqa agents review --no-model)${sha ? `, at ${sha.slice(0, 7)}` : ''}. This comment is updated on every push.</sub>`;
  const text = `${MARKER}\n${review}`;
  return text.length + footer.length > MAX_BODY
    ? `${text.slice(0, MAX_BODY - footer.length - 40)}\n\n… (cut; run it locally for the rest)${footer}`
    : `${text}${footer}`;
}

async function call(fetchImpl, token, method, url, body) {
  const response = await fetchImpl(url, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`GitHub ${method} ${new URL(url).pathname} answered ${response.status}`);
  return response.json();
}

/** The review comment written before: one with the marker, by the workflow's bot. */
export async function findComment({ repo, pr, token, fetch: fetchImpl = fetch }) {
  for (let page = 1; page <= 20; page++) {
    const comments = await call(
      fetchImpl,
      token,
      'GET',
      `${API}/repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`,
    );
    const found = comments.find((c) => c.user?.type === 'Bot' && c.body?.startsWith(MARKER));
    if (found) return found;
    if (comments.length < 100) return undefined;
  }
  return undefined;
}

/** The review file's path, only when it is a Markdown file inside `root` (the checkout); else undefined. */
export function reviewFile(arg, root = process.cwd()) {
  if (!arg) return undefined;
  const base = path.resolve(root);
  const full = path.resolve(base, arg);
  const inside = full.startsWith(base + path.sep);
  return inside && full.endsWith('.md') ? full : undefined;
}

/** Edits the review comment, or writes it when there is none; returns what it did. */
export async function upsertComment({ repo, pr, token, body, fetch: fetchImpl = fetch }) {
  if (!/^[A-Za-z0-9][\w-]*\/[A-Za-z0-9_][\w.-]*$/.test(repo ?? ''))
    throw new Error(`GITHUB_REPOSITORY is not owner/name: ${repo}`);
  if (!/^\d+$/.test(String(pr ?? ''))) throw new Error(`PR_NUMBER is not a number: ${pr}`);
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  const existing = await findComment({ repo, pr, token, fetch: fetchImpl });
  if (existing?.body === body) return { action: 'unchanged', id: existing.id };
  if (existing) {
    await call(fetchImpl, token, 'PATCH', `${API}/repos/${repo}/issues/comments/${existing.id}`, { body });
    return { action: 'updated', id: existing.id };
  }
  const created = await call(fetchImpl, token, 'POST', `${API}/repos/${repo}/issues/${pr}/comments`, {
    body,
  });
  return { action: 'created', id: created.id };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = reviewFile(process.argv[2]);
  if (process.argv[2] && !file) console.error('The review file must be a .md file inside the checkout.');
  const markdown = file && existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, HEAD_SHA } = process.env;
  upsertComment({
    repo: GITHUB_REPOSITORY,
    pr: PR_NUMBER,
    token: GITHUB_TOKEN,
    body: commentBody(markdown, HEAD_SHA),
  }).then(
    (r) => console.log(`review comment ${r.action} (${Number(r.id)})`),
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
