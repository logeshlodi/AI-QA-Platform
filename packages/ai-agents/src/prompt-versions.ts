/**
 * Versions of the system prompts the agents send to a model. A prompt's text and its version move
 * together: the prompt-library test fails when a text changes and its number here stays the same,
 * so every model run in `.aiqa/agents/runs.jsonl` can say which prompt it used (Phase 11, Sprint A0).
 *
 * This file holds numbers only, never prompt text, so any agent can import it without a cycle.
 */
export const PROMPT_VERSIONS = {
  a11y: 1,
  api: 2,
  bug: 1,
  data: 1,
  execution: 1,
  explore: 1,
  flaky: 1,
  generator: 1,
  healing: 1,
  judge: 1,
  planner: 1,
  release: 1,
  reporter: 1,
  requirement: 1,
  /** The hint appended to the triage, generator, planner and healing prompts when retrieval is on. */
  retrieve: 1,
  review: 1,
  selection: 1,
  triage: 1,
  usability: 1,
} as const;

export type PromptId = keyof typeof PROMPT_VERSIONS;

/**
 * The label a run record keeps for the prompt it sent: `triage@1`, or `triage@1+retrieve@1` when
 * the retrieve hint was appended.
 */
export function promptRef(id: PromptId, options: { retrieve?: boolean } = {}): string {
  const base = `${id}@${PROMPT_VERSIONS[id]}`;
  return options.retrieve ? `${base}+retrieve@${PROMPT_VERSIONS.retrieve}` : base;
}
