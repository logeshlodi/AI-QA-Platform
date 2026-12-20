// The evidence pack and approval for `aiqa automate` (Phase 11, Sprint A4). After a generated spec is
// reviewed, its evidence pack is written beside the test case under .aiqa/automate/<id>/, which the
// agents may write without asking (ADR 0014). Approval is a separate command a person runs after
// reading the pack: it writes the spec as a patch and, unless asked not to, commits it on a new local
// branch. Pushing and opening the pull request stay with the person, as with the healer's branches,
// unless they ask for --pr --send (Phase 12, I8), which pushes the branch and opens it on github.com.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { approvalVerdict, type EvidencePack, formatEvidencePack } from '@aiqa/ai-agents';
import { formatDryRun, GitHubPulls, githubRepoOf } from '@aiqa/integrations';
import { slug } from './heal-branch';

/** What approval reads back from evidence.json: enough to decide, and to know the spec is unchanged. */
export const evidenceRecordSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(300),
  /** Where the spec goes, from the repository root. */
  file: z.string().regex(/^[\w./-]+\.spec\.ts$/),
  ready: z.boolean(),
  reason: z.string().max(600),
  score: z.number().min(1).max(5),
  scoredBy: z.enum(['judge', 'rules']),
  run: z.enum(['passed', 'bug', 'stopped', 'not run']),
  /** The SHA-256 of spec.ts when the pack was written, so a later hand edit is noticed. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** The command that approves one case, as the pack shows it. */
export const approveCommand = (id: string) => `pnpm aiqa automate-approve ${id}`;

/** Writes evidence.md, evidence.json and spec.patch into the case's folder. Returns the record. */
export function writeEvidence(folder: string, pack: EvidencePack, code: string): EvidenceRecord {
  const verdict = approvalVerdict(pack);
  const record: EvidenceRecord = {
    version: 1,
    id: pack.testCase.id,
    title: pack.testCase.title,
    file: pack.file,
    ready: verdict.ready,
    reason: verdict.reason,
    score: pack.review.score,
    scoredBy: pack.review.scoredBy,
    run: pack.run?.status ?? 'not run',
    sha256: sha256(code),
  };
  fs.writeFileSync(path.join(folder, 'evidence.md'), formatEvidencePack(pack, approveCommand(record.id)));
  fs.writeFileSync(path.join(folder, 'evidence.json'), `${JSON.stringify(record, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, 'spec.patch'), pack.diff);
  return record;
}

/** Reads a case's evidence record and its spec, and says why it cannot be approved if it cannot. */
export function readForApproval(folder: string): { record: EvidenceRecord; code: string } {
  const id = path.basename(folder);
  const evidenceFile = path.join(folder, 'evidence.json');
  const specFile = path.join(folder, 'spec.ts');
  if (!fs.existsSync(evidenceFile) || !fs.existsSync(specFile))
    throw new Error(
      `There is no reviewed spec for ${id}: run pnpm aiqa automate <file> --generate --run first.`,
    );
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
  } catch {
    // Read as "not a record" below, with the same sentence.
    json = undefined;
  }
  const parsed = evidenceRecordSchema.safeParse(json);
  if (!parsed.success)
    throw new Error(`${path.join(id, 'evidence.json')} could not be read: run pnpm aiqa automate again.`);
  const record = parsed.data;
  const code = fs.readFileSync(specFile, 'utf8');
  if (sha256(code) !== record.sha256)
    // The pack describes the spec as it was reviewed and run; a hand edit since then was neither.
    throw new Error(
      `spec.ts for ${id} changed after its evidence pack was written, so the pack no longer describes it. Run pnpm aiqa automate again to check the new version.`,
    );
  if (!record.ready) throw new Error(`${id} is not ready to approve. ${record.reason}`);
  return { record, code };
}

const git = (cwd: string, args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export interface Approval {
  patchFile: string;
  descriptionFile: string;
  /** The commit subject, which is also the pull request's title. */
  subject: string;
  /** The local branch the spec was committed on, when one was made. */
  branch?: string;
}

/**
 * Approves one reviewed case: writes approved.patch and approved.md (the pull-request title and body)
 * in its folder and, with `branch`, writes the spec into the repository and commits it alone on a new
 * `automate/<id>` branch. Refuses when the pack is not ready, the spec changed since its review, or a
 * file is already at the spec's place.
 */
export function approveAutomation(repoRoot: string, folder: string, options: { branch: boolean }): Approval {
  const { record, code } = readForApproval(folder);
  const patchFile = path.join(folder, 'approved.patch');
  const descriptionFile = path.join(folder, 'approved.md');
  fs.copyFileSync(path.join(folder, 'spec.patch'), patchFile);
  const subject = `test(automate): add the spec for test case ${record.id}`.slice(0, 100);
  // commitlint takes body lines of at most 100 characters, so each fact is a short line of its own.
  const title = record.title.length > 70 ? `${record.title.slice(0, 69)}…` : record.title;
  const body = [
    `Automates "${title}" (${record.id}).`,
    '',
    `Review score ${record.score} of 5, scored by ${record.scoredBy === 'judge' ? 'the judge model' : 'the rules'}.`,
    'The run in Chromium passed.',
    '',
    'The evidence pack (test case, step-to-assertion map, run with trace, review and diff)',
    `is .aiqa/automate/${record.id}/evidence.md.`,
  ].join('\n');
  fs.writeFileSync(descriptionFile, `# ${subject}\n\n${body}\n`);
  if (!options.branch) return { patchFile, descriptionFile, subject };

  const target = path.join(repoRoot, record.file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    // "wx" creates the file only if nothing is there, in one step, so a spec that appears between a
    // check and the write is never overwritten.
    fs.writeFileSync(target, code, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error(`${record.file} already exists: approve would overwrite it, so nothing was committed.`);
    throw error;
  }
  const branch = approvalBranch(record.id);
  try {
    git(repoRoot, ['switch', '-c', branch]);
  } catch (error) {
    // No branch, so the spec written a moment ago is taken away again; the patch stays.
    fs.rmSync(target, { force: true });
    throw error;
  }
  // Only the new spec is added, so nothing else in the working tree is swept into the commit.
  git(repoRoot, ['add', '--', record.file]);
  git(repoRoot, ['commit', '-m', subject, '-m', body]);
  return { patchFile, descriptionFile, subject, branch };
}

/** The local branch an approved case is committed on. */
export const approvalBranch = (id: string) => `automate/${slug(id)}`;

export interface PullRequestOptions {
  base: string;
  /** Push the branch and open the pull request; without it both are printed, and nothing is done. */
  send: boolean;
  token?: string;
  /** For tests: stand-ins for git push and fetch. */
  push?: (branch: string) => void;
  fetch?: typeof fetch;
}

export interface PullRequestResult {
  /** What was done, or would be done, line by line, for the person to read. */
  lines: string[];
  url?: string;
}

/**
 * `aiqa automate-approve <id> --pr` (Phase 12, I8; off by default): after approval made the branch,
 * pushes it to origin and opens a pull request on github.com with the evidence pack as its body.
 * Without `send` it pushes nothing and prints the push and the request instead.
 */
export async function openApprovalPullRequest(
  repoRoot: string,
  folder: string,
  approval: Pick<Approval, 'subject' | 'branch'> & { branch: string },
  options: PullRequestOptions,
): Promise<PullRequestResult> {
  const target = githubRepoOf(git(repoRoot, ['remote', 'get-url', 'origin']));
  const evidence = path.join(folder, 'evidence.md');
  const body = fs.existsSync(evidence)
    ? fs.readFileSync(evidence, 'utf8')
    : fs.readFileSync(path.join(folder, 'approved.md'), 'utf8');
  // Checked before the push, so a missing token stops before anything leaves the machine.
  const pulls = new GitHubPulls(options.token, { send: options.send, fetch: options.fetch });
  const push = `git push -u origin ${approval.branch}`;
  if (!options.send) {
    const planned = await pulls.open({
      ...target,
      head: approval.branch,
      base: options.base,
      title: approval.subject,
      body,
    });
    const request = planned.sent ? undefined : planned.request;
    return {
      lines: [
        `Dry run: nothing pushed and no pull request opened (add --send to do both).`,
        `Would run: ${push}`,
        ...(request ? ['', formatDryRun(request).split('\n').slice(1).join('\n')] : []),
      ],
    };
  }
  (options.push ?? ((b) => git(repoRoot, ['push', '-u', 'origin', b])))(approval.branch);
  const opened = await pulls.open({
    ...target,
    head: approval.branch,
    base: options.base,
    title: approval.subject,
    body,
  });
  if (!opened.sent) throw new Error('The pull request was not sent.');
  return {
    lines: [
      `Pushed ${approval.branch} to origin.`,
      `Opened pull request #${opened.data.number}: ${opened.data.html_url}`,
    ],
    url: opened.data.html_url,
  };
}
