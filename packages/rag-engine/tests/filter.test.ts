// The filter from outside: flags and tool arguments become a SearchFilter, or a clear error.
import { describe, expect, it } from 'vitest';
import { isoDay, parseFilterFlags, searchFilterSchema } from '@aiqa/rag-engine';

describe('parseFilterFlags', () => {
  it('gives an empty filter for no flags, so the default search is unchanged', () => {
    expect(parseFilterFlags({})).toEqual({});
  });

  it('splits comma lists and keeps the dates', () => {
    expect(
      parseFilterFlags({
        source: 'docs, run-history,',
        kind: 'record',
        since: '2026-12-01',
        until: '2026-12-17',
        trustedOnly: true,
      }),
    ).toEqual({
      sources: ['docs', 'run-history'],
      kinds: ['record'],
      since: '2026-12-01',
      until: '2026-12-17',
      trustedOnly: true,
    });
  });

  it('names the flag and what it takes when a value is wrong', () => {
    expect(() => parseFilterFlags({ kind: 'pdf' })).toThrow(
      '--kind: expected one of markdown, typescript, jsonl, record.',
    );
    expect(() => parseFilterFlags({ since: '17/12/2026' })).toThrow(/^--since: expected a day as YYYY-MM-DD/);
    expect(() => parseFilterFlags({ until: '2026-02-30' })).toThrow(/^--until: expected a day that exists/);
    expect(() => parseFilterFlags({ since: '2026-12-17', until: '2026-12-01' })).toThrow(
      /since.*is after.*until/,
    );
  });
});

describe('searchFilterSchema', () => {
  it('accepts a day and refuses a day with a time', () => {
    expect(isoDay.safeParse('2024-02-29').success).toBe(true);
    expect(isoDay.safeParse('2026-12-17T10:00').success).toBe(false);
    expect(searchFilterSchema.safeParse({ kinds: ['markdown'], since: '2026-01-01' }).success).toBe(true);
  });
});
