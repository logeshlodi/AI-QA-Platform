/**
 * The one way an agent run stops on purpose (Phase 11, Sprint A0). Every agent already falls back to
 * its rules when the model fails; a refusal goes down the same path with a reason a person can act
 * on, and the run log says it was a guardrail, not a broken model.
 */
export type RefusalKind = 'injection' | 'token-budget';

export class AgentRefusal extends Error {
  constructor(
    readonly kind: RefusalKind,
    message: string,
  ) {
    super(message);
    this.name = 'AgentRefusal';
  }
}

export const isRefusal = (error: unknown): error is AgentRefusal => error instanceof AgentRefusal;

/** The run log's reason for a failed call: `refused (token-budget): ...` or `model failed: ...`. */
export function failureReason(error: unknown): string {
  if (isRefusal(error)) return `refused (${error.kind}): ${error.message}`;
  return `model failed: ${(error as Error).message.split('\n')[0]}`;
}
