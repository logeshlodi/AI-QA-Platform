# Diagnosis: "a shopper sees the cart total" fails 2/20

Evidence: trace shows `toHaveText('$29.98')` read `$14.99` 120 ms after the second click; the network panel shows `/api/cart` still pending.
Cause: timing race — the assertion polled before the cart update returned, and the UI briefly shows the old total.
Fix: `await Promise.all([page.waitForResponse('**/api/cart'), cart.add(item)])`.
Verified: 40/40 with `--repeat-each=40 --workers=4`.
