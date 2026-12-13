// Checkpoints for workflow runs: the run's state written to .aiqa/runs/<id>/state.json after every
// step, so `--resume <id>` carries on after a crash from the last finished step.
import fs from 'node:fs';
import path from 'node:path';
import { type WorkflowState, workflowStateSchema } from './types';

/** Repository root: packages/ai-agents/src/workflow -> ../../../.. */
export const RUNS_DIR = path.resolve(__dirname, '..', '..', '..', '..', '.aiqa', 'runs');

export interface CheckpointStore {
  save(state: WorkflowState): void;
  /** The saved state, or undefined when there is none for that id. Throws on a damaged file. */
  load(id: string): WorkflowState | undefined;
}

/** One folder per run. The state is replaced whole each time, never edited in place. */
export class FileCheckpointStore implements CheckpointStore {
  constructor(private readonly dir = RUNS_DIR) {}

  save(state: WorkflowState): void {
    const folder = this.folder(state.id);
    fs.mkdirSync(folder, { recursive: true });
    // Write beside the file and rename over it: a crash mid-write leaves the last good state.
    const file = path.join(folder, 'state.json');
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(state, null, 2));
    fs.renameSync(temp, file);
  }

  load(id: string): WorkflowState | undefined {
    let text: string;
    try {
      text = fs.readFileSync(path.join(this.folder(id), 'state.json'), 'utf8');
    } catch (error) {
      // No checkpoint is an answer ("start a new run"), not a failure.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    return parseCheckpoint(id, text);
  }

  private folder(id: string): string {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error(`"${id}" is not a run id.`);
    return path.join(this.dir, id);
  }
}

/** Reads a saved state, saying what is wrong when the file was cut short or edited by hand. */
function parseCheckpoint(id: string, text: string): WorkflowState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // A file cut short by a crash is not JSON at all; say so in the same words as any other damage.
    throw new Error(`The checkpoint for run ${id} is damaged:\n- (root): not valid JSON`);
  }
  const parsed = workflowStateSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `The checkpoint for run ${id} is damaged:\n${parsed.error.issues
        .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('\n')}`,
    );
  return parsed.data;
}

/** Keeps checkpoints in memory: for tests, and for runs that need no resume. */
export class MemoryCheckpointStore implements CheckpointStore {
  private readonly states = new Map<string, string>();

  save(state: WorkflowState): void {
    // Stored as text, so a later change to the live object cannot alter a saved checkpoint.
    this.states.set(state.id, JSON.stringify(state));
  }

  load(id: string): WorkflowState | undefined {
    const text = this.states.get(id);
    return text === undefined ? undefined : parseCheckpoint(id, text);
  }
}
