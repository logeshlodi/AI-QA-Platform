/**
 * Where each `aiqa automate` request stands (Phase 12, I8), read from the folder the CLI writes for
 * every test case under .aiqa/automate/<id>: testcase.json when it is read, mapping.json when it is
 * mapped onto the repository, the spec, the runs, and evidence.json last. Read-only: nothing here
 * writes, and nothing is created when the folder is missing.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Test case ids as the reader makes them; any other folder is not a request. */
const CASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
/** A request that has not reached its end and has written nothing for this long is not shown as live. */
export const LIVE_WINDOW_MS = 30 * 60_000;

export type AutomateStage =
  'read' | 'mapped' | 'outline' | 'written' | 'rejected' | 'running' | 'ran' | 'ready' | 'not-ready';

export const STAGE_LABEL: Record<AutomateStage, string> = {
  read: 'Read back',
  mapped: 'Mapped onto the repository; writing the spec',
  outline: 'An outline to finish by hand (no model)',
  written: 'Spec written and checked; reviewing',
  rejected: 'Spec failed its checks',
  running: 'Running in the browser',
  ran: 'Run finished; reviewing',
  ready: 'Ready to approve',
  'not-ready': 'Reviewed: not ready to approve',
};

/** The stages after which the CLI writes nothing more for the case. */
const FINAL: ReadonlySet<AutomateStage> = new Set(['ready', 'not-ready', 'rejected', 'outline']);

export interface AutomateCaseProgress {
  id: string;
  title: string;
  stage: AutomateStage;
  /** The evidence pack's one-sentence verdict, once there is one. */
  reason?: string;
  updatedAt: string;
  /** Not finished, and written to in the last half hour. */
  live: boolean;
}

const has = (folder: string, name: string) => fs.existsSync(path.join(folder, name));

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  } catch {
    // A file cut short mid-write reads as not there yet.
    return undefined;
  }
}

/** One case's stage, from the latest file the pipeline wrote for it. */
export function stageOf(folder: string): { stage: AutomateStage; reason?: string } {
  const evidence = has(folder, 'evidence.json') ? readJson(path.join(folder, 'evidence.json')) : undefined;
  if (evidence)
    return {
      stage: evidence.ready === true ? 'ready' : 'not-ready',
      ...(typeof evidence.reason === 'string' ? { reason: evidence.reason } : {}),
    };
  if (has(folder, 'run-fix.json')) return { stage: 'ran' };
  if (has(folder, 'runs')) return { stage: 'running' };
  if (has(folder, 'rejected.spec.ts')) return { stage: 'rejected' };
  if (has(folder, 'spec.ts')) return { stage: 'written' };
  if (has(folder, 'draft.spec.ts')) return { stage: 'outline' };
  if (has(folder, 'mapping.json')) return { stage: 'mapped' };
  return { stage: 'read' };
}

/** The latest change in a case's folder, its runs included. */
function lastWrite(folder: string): number {
  let latest = 0;
  for (const entry of fs.readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    latest = Math.max(latest, fs.statSync(path.join(entry.parentPath, entry.name)).mtimeMs);
  }
  return latest;
}

/** The newest requests first, at most `limit`, each with its stage and whether it is still going. */
export function automateProgress(dir: string, now = Date.now(), limit = 10): AutomateCaseProgress[] {
  if (!fs.existsSync(dir)) return [];
  const cases: AutomateCaseProgress[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !CASE_ID.test(entry.name)) continue;
    const folder = path.join(dir, entry.name);
    const tc = readJson(path.join(folder, 'testcase.json'));
    if (!tc) continue;
    const { stage, reason } = stageOf(folder);
    const updated = lastWrite(folder);
    cases.push({
      id: entry.name,
      title: typeof tc.title === 'string' ? tc.title : entry.name,
      stage,
      ...(reason ? { reason } : {}),
      updatedAt: new Date(updated).toISOString(),
      live: !FINAL.has(stage) && now - updated < LIVE_WINDOW_MS,
    });
  }
  return cases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}
