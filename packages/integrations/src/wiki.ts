import { ConfigError } from '@aiqa/shared';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

/**
 * The repository's GitHub Wiki for the knowledge index (Phase 12, I2). A wiki is a git repository of
 * Markdown pages next to the code's (`owner/repo.wiki.git`), so it is read from a shallow clone kept
 * in `.aiqa/knowledge/wiki/`: the first sync clones it, later ones fetch and move to the newest
 * commit. Git itself sees which pages changed, and the indexer re-embeds only those.
 */
const run = promisify(execFile);

/** The wiki's clone URL for a repository's remote URL (https or ssh form). */
export function wikiUrlFor(remote: string): string {
  const trimmed = remote.trim();
  const ssh = /^git@([^:]+):(.+)$/.exec(trimmed);
  const plain = ssh ? `https://${ssh[1]}/${ssh[2]}` : trimmed;
  const https = plain.endsWith('.git') ? plain.slice(0, -'.git'.length) : plain;
  if (!https.startsWith('https://'))
    throw new ConfigError(`The wiki needs an https:// remote; the repository's is ${trimmed}.`);
  return `${https.endsWith('.wiki') ? https.slice(0, -'.wiki'.length) : https}.wiki.git`;
}

/**
 * Only an https URL or a folder on this machine (tests clone a local bare repository). git's other
 * transports (ext::, file:// with options, ssh) are refused, so a setting cannot run a command.
 */
export function checkWikiSource(url: string): void {
  if (url.startsWith('https://')) return;
  if (path.isAbsolute(url) && !url.includes('::')) return;
  throw new ConfigError(`The wiki must be an https:// URL or a folder on this machine, not ${url}.`);
}

export interface WikiSyncOptions {
  /** The wiki's clone URL; defaults to the one next to this repository's origin. */
  url?: string;
  /** Where the clone is kept (`.aiqa/knowledge/wiki`). */
  dir: string;
  /** The repository whose origin names the wiki. */
  repoRoot: string;
}

async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await run('git', args, {
    cwd,
    // Never wait for a password prompt: a wiki that needs one is reported, not hung on.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 120_000,
  });
  return stdout.trim();
}

export interface WikiSyncReport {
  source: 'wiki';
  dir: string;
  /** The commit the clone is on now, and the one it was on before (undefined on a first clone). */
  commit: string;
  before?: string;
}

/** Clones the wiki, or brings an existing clone to the newest commit. */
export async function syncWiki(options: WikiSyncOptions): Promise<WikiSyncReport> {
  const url = options.url ?? wikiUrlFor(await git(['remote', 'get-url', 'origin'], options.repoRoot));
  checkWikiSource(url);
  const { dir } = options;
  if (!existsSync(path.join(dir, '.git'))) {
    mkdirSync(path.dirname(dir), { recursive: true });
    try {
      // Pages exactly as committed: Git for Windows' core.autocrlf=true would turn them into CRLF,
      // so the same wiki would index differently on the laptop's Jenkins than on Linux CI.
      await git(['clone', '--depth', '1', '-c', 'core.autocrlf=false', '--', url, dir]);
    } catch (error) {
      throw new ConfigError(
        `Could not clone the wiki from ${url}. Turn the wiki on in the repository's settings and add one page. (${firstLine(error)})`,
      );
    }
    return { source: 'wiki', dir, commit: await git(['rev-parse', 'HEAD'], dir) };
  }
  // A clone made before the setting above gets it now, before reset rewrites its pages.
  await git(['config', 'core.autocrlf', 'false'], dir);
  const before = await git(['rev-parse', 'HEAD'], dir);
  await git(['fetch', '--depth', '1', '--', url], dir);
  // The clone is ours alone (git-ignored, never edited), so moving it to what was fetched is safe.
  await git(['reset', '--hard', 'FETCH_HEAD'], dir);
  return { source: 'wiki', dir, before, commit: await git(['rev-parse', 'HEAD'], dir) };
}

function firstLine(error: unknown): string {
  const text = (error as { stderr?: string }).stderr || (error as Error).message;
  return text.split('\n').find((l) => l.trim()) ?? '';
}

export function formatWikiReport(report: WikiSyncReport): string {
  const short = report.commit.slice(0, 7);
  if (!report.before) return `wiki: cloned at ${short} (${report.dir})`;
  if (report.before === report.commit) return `wiki: unchanged at ${short} (${report.dir})`;
  return `wiki: ${report.before.slice(0, 7)} to ${short} (${report.dir})`;
}
