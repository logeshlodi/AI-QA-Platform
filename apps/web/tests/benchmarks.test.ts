// Unit tests for the benchmark tiles: each figure says what it is, or why there is none yet.
import { describe, expect, it } from 'vitest';
import { benchmarks, benchmarkTiles } from '../src/lib/benchmarks';

describe('benchmarkTiles', () => {
  it('says what each figure is, or why there is none yet', () => {
    const tiles = benchmarkTiles(
      benchmarks(
        [],
        [{ outcome: 'healed' }, { outcome: 'refused' }],
        [{ agent: 'triage', durationMs: 152_000, source: 'model' }],
        undefined,
      ),
    );
    expect(tiles).toEqual([
      { label: 'Healing success', value: '50%', hint: '1 of 2 heal attempts healed' },
      { label: 'Average triage time', value: '152 s', hint: '1 triage run; model 152 s' },
      {
        label: 'Flaky reduction since quarantine',
        value: 'Not measured yet',
        hint: 'no test has been quarantined',
      },
    ]);
  });

  it('shows the flaky figures once the quarantine has runs on both sides', () => {
    const tiles = benchmarkTiles({
      flaky: {
        since: '2026-12-14T00:00:00.000Z',
        before: { runs: 2, flakyPerRun: 1.5 },
        after: { runs: 2, flakyPerRun: 0.5 },
        reductionPct: 66.7,
      },
    });
    expect(tiles[2]).toEqual({
      label: 'Flaky reduction since quarantine',
      value: '66.7%',
      hint: '1.5 flaky tests a run before 2026-12-14, 0.5 since',
    });
    expect(benchmarkTiles({})[0]!.value).toBe('Not measured yet');
  });
});
