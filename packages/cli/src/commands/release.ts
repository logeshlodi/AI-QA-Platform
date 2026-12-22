// aiqa release check: reads the release evidence, checks every gate and exits 0 for go or 1 for no-
// go.
import { readReleaseSources, releaseCheck, renderReleaseCheck, type ReleaseCheck } from '@aiqa/ai-agents';

export interface ReleaseCheckFlags {
  /** The repository root the evidence files are read under. */
  root: string;
  historyDir?: string;
  /** quarantine.json; default: the repository's, or AIQA_QUARANTINE_FILE. */
  quarantineFile?: string;
  release?: string;
  strict?: boolean;
  maxAgeDays?: string;
  json?: boolean;
}

/** What is being released: the flag, then the CI system's branch or tag, then "this build". */
export function releaseName(given: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  return (
    given?.trim() || env.GITHUB_REF_NAME || env.BUILD_SOURCEBRANCHNAME || env.BRANCH_NAME || 'this build'
  );
}

/**
 * `aiqa release check`: every gate's latest result from disk and the release agent's note by its
 * rules (no model), as Markdown or JSON. The exit code is the check's: 0 on a go, 1 otherwise.
 */
export function runReleaseCheck(
  flags: ReleaseCheckFlags,
  env: NodeJS.ProcessEnv = process.env,
): { text: string; check: ReleaseCheck } {
  const maxAgeDays = flags.maxAgeDays === undefined ? undefined : Number(flags.maxAgeDays);
  if (maxAgeDays !== undefined && !(Number.isInteger(maxAgeDays) && maxAgeDays >= 0))
    throw new Error(`--max-age-days must be a whole number of days, not "${flags.maxAgeDays}"`);
  const sources = readReleaseSources({
    root: flags.root,
    historyDir: flags.historyDir,
    quarantineFile: flags.quarantineFile,
  });
  const check = releaseCheck(sources, {
    release: releaseName(flags.release, env),
    strict: flags.strict,
    maxAgeDays,
  });
  const text = flags.json ? JSON.stringify(check, null, 2) : renderReleaseCheck(check);
  return { text, check };
}
