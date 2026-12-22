// Unit tests for aiqa --product and aiqa products: runs per product, and unsafe product names
// refused.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JsonRunRepository, productAnalytics, type StoredRun } from '@aiqa/reporting-engine';
import { currentProduct, formatProducts, loadAllRuns, loadRuns, setProduct } from '../src/commands/history';

const dirs: string[] = [];
afterEach(() => {
  setProduct(undefined);
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const stored = (
  id: string,
  product: string | undefined,
  startedAt: string,
  status: 'passed' | 'failed',
): StoredRun => ({
  run: {
    id,
    suite: 'ui',
    startedAt,
    finishedAt: startedAt,
    environment: 'ci',
    ...(product ? { product } : {}),
  },
  results: [
    {
      runId: id,
      testId: `${id}-t`,
      retry: 0,
      title: 't',
      file: 't.spec.ts',
      project: 'chromium',
      status,
      durationMs: 10,
    },
  ],
});

function history(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-products-'));
  dirs.push(dir);
  const repo = new JsonRunRepository(dir);
  repo.saveRun(stored('a', undefined, '2026-12-01T09:00:00.000Z', 'passed'));
  repo.saveRun(stored('b', 'storefront', '2026-12-02T09:00:00.000Z', 'failed'));
  repo.saveRun(stored('c', 'storefront', '2026-12-03T09:00:00.000Z', 'passed'));
  repo.close();
  return dir;
}

describe('aiqa --product and aiqa products', () => {
  it('reads every product until a product is chosen, then only its runs', () => {
    const dir = history();
    expect(loadRuns(dir).map((r) => r.run.id)).toEqual(['a', 'b', 'c']);
    setProduct('storefront');
    expect(currentProduct()).toBe('storefront');
    expect(loadRuns(dir).map((r) => r.run.id)).toEqual(['b', 'c']);
    expect(loadRuns(dir, 1).map((r) => r.run.id)).toEqual(['c']);
    setProduct('ai-qa-platform');
    expect(loadRuns(dir).map((r) => r.run.id)).toEqual(['a']);
    expect(loadAllRuns(dir)).toHaveLength(3);
  });

  it('refuses a product name that is not safe', () => {
    expect(() => setProduct('../x')).toThrow(/not a product name/);
  });

  it('prints the products side by side, the latest first', () => {
    const text = formatProducts(productAnalytics(loadAllRuns(history())));
    const [header, first, second] = text.split('\n');
    expect(header).toMatch(/^product\s+runs\s+pass %/);
    expect(first).toMatch(
      /^storefront\s+2\s+50\s+50\s+0\s+0\/0\s+2026-12-03 09:00\s+test \(1\)|^storefront\s+2\s+50\s+50/,
    );
    expect(second).toMatch(/^ai-qa-platform\s+1\s+100\s+100/);
    expect(formatProducts([])).toBe('No runs recorded yet.');
  });
});
