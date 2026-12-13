import { CLIENTS } from '../../src/auth';
import { TokenManager } from '../../src/token-manager';
import { expect, freshProducts, test } from '../../src/fixtures';

// The token manager (src/token-manager.ts) against the stack's Keycloak and the order service: one
// request to Keycloak per role however many calls use it, a short-lived token replaced before the
// service would refuse it, and no token in what the manager prints. The unit tests cover the timing
// and redaction rules with a fake clock; these show they hold against the real identity provider.

test.describe('Token manager fixture', { tag: ['@auth', '@security', '@regression', '@team-orders'] }, () => {
  test.beforeEach(({ authEnabled }) => {
    test.skip(!authEnabled, 'this stack runs the order service without auth (no Keycloak)');
  });

  test.afterEach(async ({ db, seed }) => {
    await db.query('DELETE FROM products WHERE sku = ANY($1)', [freshProducts(seed, 3).map((p) => p.sku)]);
  });

  test('one token per role serves every call, and the service accepts it', async ({ service, seed }) => {
    const tokens = new TokenManager();
    for (const p of freshProducts(seed, 3)) {
      const answer = await service.put(`/products/${p.sku}`, {
        headers: await tokens.headers(CLIENTS.catalogAdmin),
        data: { name: p.name, priceCents: p.priceCents, stock: p.stock },
      });
      expect(answer.status(), p.sku).toBeLessThan(300);
    }
    expect(tokens.fetched.get(CLIENTS.catalogAdmin)).toBe(1);
    expect(String(tokens)).toBe('[TokenManager: 1 cached]');
  });

  test('a 2-second token is replaced before it expires, so no call is refused for it', async ({
    service,
    seed,
  }) => {
    test.setTimeout(30_000);
    const tokens = new TokenManager();
    const [p] = freshProducts(seed, 1);
    const first = await tokens.token(CLIENTS.shortLived);
    // Call for a little over two lifetimes: every answer must be a success, with a new token by then.
    const started = Date.now();
    await expect
      .poll(
        async () => {
          const answer = await service.put(`/products/${p!.sku}`, {
            headers: await tokens.headers(CLIENTS.shortLived),
            data: { name: p!.name, priceCents: p!.priceCents, stock: p!.stock },
          });
          expect(answer.status(), 'every call is accepted').toBeLessThan(300);
          return Date.now() - started;
        },
        { timeout: 20_000, intervals: [250] },
      )
      .toBeGreaterThan(4_500);
    expect(await tokens.token(CLIENTS.shortLived)).not.toBe(first);
    expect(tokens.fetched.get(CLIENTS.shortLived)).toBeGreaterThanOrEqual(3);
  });
});
