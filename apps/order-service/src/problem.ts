import { STATUS_CODES } from 'node:http';
import { z } from 'zod';

/**
 * Problem details (RFC 9457): one machine-readable shape for every error. A client that asks for it
 * with `Accept: application/problem+json` gets `type`, `title`, `status`, `detail` and `instance`;
 * other clients keep the service's original `{ "error": "..." }`. Both carry `error`, so code that
 * reads it works either way.
 */

export const PROBLEM_TYPE = 'application/problem+json';

/** Where each kind of problem is explained; the `type` member is this URI. */
const TYPE_BASE = 'https://github.com/logeshlodi/AI-QA-Platform/blob/main/docs/api-problems.md#';

export const problemDetails = z.object({
  type: z.url(),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().min(1),
  instance: z.string().min(1).optional(),
  error: z.string().min(1),
});
export type ProblemDetails = z.infer<typeof problemDetails>;

/** A slug for the status, used as the anchor of the type URI: 404 -> "not-found". */
function slug(status: number): string {
  return (STATUS_CODES[status] ?? 'error')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function problem(status: number, detail: string, instance?: string): ProblemDetails {
  return {
    type: `${TYPE_BASE}${slug(status)}`,
    title: STATUS_CODES[status] ?? 'Error',
    status,
    detail,
    ...(instance ? { instance } : {}),
    error: detail,
  };
}

/** Whether the Accept header asks for problem details (a plain `*\/*` or JSON keeps the old shape). */
export function wantsProblem(accept: string | undefined): boolean {
  return (accept ?? '').split(',').some((part) => part.split(';')[0]!.trim().toLowerCase() === PROBLEM_TYPE);
}
