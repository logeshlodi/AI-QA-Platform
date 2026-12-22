// The prompt library: every agent prompt with its version and hash, checked against a lock file so
// changes are reviewed.
import { createHash } from 'node:crypto';
import { A11Y_SYSTEM } from './a11y/agent';
import { API_SYSTEM } from './api/agent';
import { AUTOMATE_HINT } from './testcase/assertions';
import { BUG_SYSTEM } from './bug/agent';
import { DATA_SYSTEM } from './data/agent';
import { EXECUTION_SYSTEM } from './execution/agent';
import { EXPLORE_SYSTEM } from './explore/agent';
import { FLAKY_SYSTEM } from './flaky/agent';
import { GENERATOR_SYSTEM } from './generator/agent';
import { HEALING_SYSTEM } from './healing/agent';
import { JUDGE_FAST_SYSTEM, JUDGE_SYSTEM } from './judge';
import { PLANNER_SYSTEM } from './planner/agent';
import { type PromptId, PROMPT_VERSIONS } from './prompt-versions';
import { RELEASE_SYSTEM } from './release/agent';
import { REPORTER_SYSTEM } from './reporter/agent';
import { REQUIREMENT_SYSTEM } from './requirement/agent';
import { STORYGEN_SYSTEM } from './storygen/agent';
import { SQL_SYSTEM } from './sql/agent';
import { TESTCASES_SYSTEM } from './story/testcases';
import { RETRIEVE_HINT } from './retrieve';
import { REVIEW_SYSTEM } from './review/agent';
import { SELECTION_SYSTEM } from './selection/agent';
import { TRIAGE_SYSTEM } from './triage/agent';
import { USABILITY_SYSTEM } from './usability/agent';

export interface LibraryPrompt {
  id: PromptId;
  version: number;
  text: string;
  /** sha256 of the text, so a lock file can tell a changed prompt from an unchanged one. */
  sha256: string;
}

const TEXTS: Record<PromptId, string> = {
  a11y: A11Y_SYSTEM,
  api: API_SYSTEM,
  automate: AUTOMATE_HINT,
  bug: BUG_SYSTEM,
  data: DATA_SYSTEM,
  execution: EXECUTION_SYSTEM,
  explore: EXPLORE_SYSTEM,
  flaky: FLAKY_SYSTEM,
  generator: GENERATOR_SYSTEM,
  healing: HEALING_SYSTEM,
  judge: JUDGE_SYSTEM,
  'judge-fast': JUDGE_FAST_SYSTEM,
  planner: PLANNER_SYSTEM,
  release: RELEASE_SYSTEM,
  storygen: STORYGEN_SYSTEM,
  reporter: REPORTER_SYSTEM,
  requirement: REQUIREMENT_SYSTEM,
  testcases: TESTCASES_SYSTEM,
  retrieve: RETRIEVE_HINT,
  review: REVIEW_SYSTEM,
  selection: SELECTION_SYSTEM,
  sql: SQL_SYSTEM,
  triage: TRIAGE_SYSTEM,
  usability: USABILITY_SYSTEM,
};

export function promptHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Every system prompt with its version and hash, sorted by id. */
export function promptLibrary(): LibraryPrompt[] {
  return (Object.keys(PROMPT_VERSIONS) as PromptId[])
    .sort((a, b) => a.localeCompare(b))
    .map((id) => ({
      id,
      version: PROMPT_VERSIONS[id],
      text: TEXTS[id],
      sha256: promptHash(TEXTS[id]),
    }));
}

/** The lock file's shape: for each prompt, the hash of each version that was ever accepted. */
export type PromptLock = Record<string, Record<string, string>>;

export interface LockProblem {
  id: string;
  kind: 'changed-without-bump' | 'not-locked' | 'unknown-in-lock';
  message: string;
}

/**
 * Compares the library with the lock. A text whose hash differs from the one locked for the same
 * version is the one mistake this exists to catch: it means runs logged under one version sent two
 * different prompts.
 */
export function checkPromptLock(library: LibraryPrompt[], lock: PromptLock): LockProblem[] {
  const problems: LockProblem[] = [];
  for (const p of library) {
    const locked = lock[p.id]?.[String(p.version)];
    if (locked === undefined)
      problems.push({
        id: p.id,
        kind: 'not-locked',
        message:
          `The ${p.id} prompt, version ${p.version}, is not in the prompt lock. ` +
          'Every prompt version a run can name must be recorded, or the run log cannot be traced. ' +
          'Run `pnpm test:unit packages/ai-agents` locally to add it, then commit versions.lock.json.',
      });
    else if (locked !== p.sha256)
      problems.push({
        id: p.id,
        kind: 'changed-without-bump',
        message:
          `The ${p.id} prompt changed but its version is still ${p.version}. ` +
          'A prompt text and its version move together, or two different prompts share one label in runs.jsonl. ' +
          `Bump ${p.id} to ${p.version + 1} in packages/ai-agents/src/prompt-versions.ts, then run the unit tests locally to lock it.`,
      });
  }
  const ids = new Set(library.map((p) => p.id as string));
  for (const id of Object.keys(lock))
    if (!ids.has(id))
      problems.push({
        id,
        kind: 'unknown-in-lock',
        message:
          `The prompt lock names ${id}, which the library no longer has. ` +
          'A removed prompt left in the lock hides typos in new ids. ' +
          `Delete the ${id} entry from versions.lock.json.`,
      });
  return problems;
}

/** The lock with every version missing from it added. Existing entries are never changed. */
export function extendPromptLock(library: LibraryPrompt[], lock: PromptLock): PromptLock {
  const next: PromptLock = {};
  for (const [id, versions] of Object.entries(lock)) next[id] = { ...versions };
  for (const p of library) {
    const versions = (next[p.id] ??= {});
    versions[String(p.version)] ??= p.sha256;
  }
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}
