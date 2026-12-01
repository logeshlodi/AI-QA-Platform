# Example builder

```ts
export const buildDiscount = (over: Partial<Discount> = {}): Discount => ({
  code: `SAVE${rng.int(10, 99)}`,
  percent: 10,
  expiresAt: days(7),
  ...over,
});
export const expiredDiscount = () => buildDiscount({ expiresAt: days(-1) });
```
