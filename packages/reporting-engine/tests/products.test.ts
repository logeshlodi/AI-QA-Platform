// Unit tests for several products in one run history, and product analytics side by side.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRODUCT,
  productAnalytics,
  productName,
  productOf,
  productsOf,
  runsOfProduct,
  summarize,
} from '../src';
import { run } from './helpers';

const of = (product?: string) => {
  const stored = run({ a: ['passed'] });
  if (product) stored.run.product = product;
  return stored;
};

describe('products: several applications in one run history', () => {
  it('puts a run that names no product in the default one', () => {
    expect(productOf(of())).toBe(DEFAULT_PRODUCT);
    expect(productOf(of('storefront'))).toBe('storefront');
    expect(productOf(of('storefront').run)).toBe('storefront');
    expect(summarize(of('storefront')).product).toBe('storefront');
  });

  it('lists the products and picks out the runs of one', () => {
    const runs = [of(), of('storefront'), of('payments'), of('storefront')];
    expect(productsOf(runs)).toEqual([DEFAULT_PRODUCT, 'payments', 'storefront']);
    expect(runsOfProduct(runs, 'storefront')).toHaveLength(2);
    expect(runsOfProduct(runs, DEFAULT_PRODUCT)).toEqual([runs[0]]);
    expect(runsOfProduct(runs)).toHaveLength(4);
  });

  it('takes a product name that is safe in a URL and a file name, and refuses others', () => {
    expect(productName(' storefront ')).toBe('storefront');
    expect(productName('payments.v2_eu-west')).toBe('payments.v2_eu-west');
    expect(productName('')).toBeUndefined();
    expect(productName(undefined)).toBeUndefined();
    for (const bad of ['../etc', 'two words', '-dash', 'a'.repeat(65), '<b>'])
      expect(() => productName(bad)).toThrow(/not a product name/);
  });
});

describe('productAnalytics: products side by side', () => {
  it('gives each product its pass rate, failures by category, flaky tests and heals', () => {
    const shop1 = run({ checkout: ['failed', 'failed'], cart: ['passed'] });
    shop1.run.product = 'storefront';
    shop1.run.startedAt = '2026-12-02T09:00:00.000Z';
    shop1.results[1]!.failureCategory = 'product';
    const shop2 = run({ checkout: ['passed'], cart: ['passed'] });
    shop2.run.product = 'storefront';
    shop2.run.startedAt = '2026-12-03T09:00:00.000Z';
    const platform = run({ login: ['failed'] });
    platform.run.startedAt = '2026-12-01T09:00:00.000Z';

    const [shop, own] = productAnalytics(
      [platform, shop1, shop2],
      [
        { testId: 'checkout', outcome: 'healed' },
        { testId: 'login', outcome: 'refused' },
        { testId: 'elsewhere', outcome: 'healed' },
      ],
    );
    expect(shop).toMatchObject({
      product: 'storefront',
      runs: 2,
      passRate: 75,
      greenRuns: 50,
      failures: [{ category: 'product', count: 1 }],
      heals: { healed: 1, refused: 0 },
    });
    expect(own).toMatchObject({
      product: DEFAULT_PRODUCT,
      runs: 1,
      passRate: 0,
      failures: [{ category: 'test', count: 1 }],
      heals: { healed: 0, refused: 1 },
    });
  });
});
