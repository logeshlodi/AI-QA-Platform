// Answer cache: a model's parsed answer kept on disk, keyed by everything that decides it, so an eval
// that sends the exact same request again reads the answer instead of waiting minutes for a CPU model.
//
// The agents nightly sends the same requests every night: the eval cases, prompts and models change
// far less often than the night comes round, and at temperature 0 the same request gets the same
// answer (the kit evals scored 17 of 36 on seven nights running). The Jenkinsfile turns the cache on
// for the nightly only and names its folder after the Ollama models' ids, so a pulled model starts a
// new folder; the weekly full run leaves it off and asks every question afresh.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** What decides an answer: the model, the agent, and the exact system prompt and prompt it is sent. */
export interface AnswerKey {
  model: string;
  agent: string;
  system: string;
  prompt: string;
}

export function answerKey(key: AnswerKey): string {
  return createHash('sha256')
    .update(JSON.stringify([key.model, key.agent, key.system, key.prompt]))
    .digest('hex');
}

/** One file per answer: safe to delete at any time, and readable by hand. */
export class AnswerCache {
  constructor(readonly dir: string) {}

  private file(key: AnswerKey): string {
    return path.join(this.dir, `${answerKey(key)}.json`);
  }

  /** The kept answer, or undefined when there is none or the file cannot be read. */
  get(key: AnswerKey): unknown {
    try {
      return (JSON.parse(fs.readFileSync(this.file(key), 'utf8')) as { output: unknown }).output;
    } catch {
      return undefined;
    }
  }

  /**
   * Writes through a temporary file, so a run killed mid-write never leaves half an answer. Never
   * throws: a full disk costs the next run a model call, not this run its answer.
   */
  set(key: AnswerKey, output: unknown): void {
    const file = this.file(key);
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ agent: key.agent, model: key.model, output }));
      fs.renameSync(tmp, file);
    } catch {
      fs.rmSync(tmp, { force: true });
    }
  }
}
