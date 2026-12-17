// The search filter as it arrives from outside (the CLI's flags, the MCP tool's arguments): checked
// with zod here, once, so a typo in a kind or a date is an error that says what is allowed, rather
// than a filter that silently matches nothing.
import { z } from 'zod';
import type { DocumentKind, SearchFilter } from './types';

/** Every document kind, in the order the help text lists them. */
export const DOCUMENT_KINDS = [
  'markdown',
  'typescript',
  'jsonl',
  'record',
] as const satisfies readonly DocumentKind[];

/** A calendar day as YYYY-MM-DD that exists (no 2026-02-30). */
export const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'a day as YYYY-MM-DD')
  // zod runs this check even when the pattern failed, so a string that is not a date must not throw.
  .refine((day) => {
    const date = new Date(`${day}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
  }, 'a day that exists');

/** A search filter from outside. Every field is optional; `since` may not be after `until`. */
export const searchFilterSchema = z
  .object({
    sources: z.array(z.string().min(1)).optional(),
    trustedOnly: z.boolean().optional(),
    kinds: z.array(z.enum(DOCUMENT_KINDS)).optional(),
    since: isoDay.optional(),
    until: isoDay.optional(),
  })
  .refine((f) => !f.since || !f.until || f.since <= f.until, {
    message: '`since` is after `until`, so nothing could match',
  });

/** The words of a comma-separated flag, trimmed, empty ones dropped. */
const list = (value: string | undefined): string[] | undefined => {
  const items = value
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items?.length ? items : undefined;
};

/** The flags `rag search` and `rag ask` take, as commander gives them. */
export interface FilterFlags {
  source?: string;
  kind?: string;
  since?: string;
  until?: string;
  trustedOnly?: boolean;
}

/** The flag each filter field comes from, to name it in an error. */
const FLAG_OF: Record<string, string> = {
  sources: '--source',
  kinds: '--kind',
  since: '--since',
  until: '--until',
};

/**
 * Turns the CLI's flags into a filter, or throws an error naming the bad flag. Fields that were not
 * given are left out, so an empty set of flags is an empty filter: the search Phase 10 measured.
 */
export function parseFilterFlags(flags: FilterFlags): SearchFilter {
  const result = searchFilterSchema.safeParse({
    sources: list(flags.source),
    kinds: list(flags.kind),
    since: flags.since,
    until: flags.until,
    trustedOnly: flags.trustedOnly || undefined,
  });
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path[0];
    const flag = typeof field === 'string' ? FLAG_OF[field] : undefined;
    const message =
      field === 'kinds'
        ? `expected one of ${DOCUMENT_KINDS.join(', ')}`
        : `expected ${issue?.message ?? 'a valid value'}`;
    throw new Error(flag ? `${flag}: ${message}.` : `The filter: ${issue?.message ?? 'not valid'}.`);
  }
  // Leaves out undefined fields, so the filter compares equal to one written by hand.
  return Object.fromEntries(Object.entries(result.data).filter(([, v]) => v !== undefined)) as SearchFilter;
}
