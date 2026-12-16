Saved the paste as `.aiqa/testcases/SD-101.txt` and read it back with `pnpm aiqa automate .aiqa/testcases/SD-101.txt`:
SD-101 "Add a backpack to the cart", three steps, two expected results (the badge shows 1; the
backpack is listed at $29.99). The reader noted no page address in the steps; the case names
SauceDemo, so the target is saucedemo. You confirmed the reading.

Ran `pnpm aiqa automate .aiqa/testcases/SD-101.txt --generate --run`: the spec is at
`.aiqa/automate/SD-101/sd-101.spec.ts`; run 1 passed in Chromium (trace kept).

From `evidence.md`: ready to approve. Score 4.5 of 5 (gate 4): coverage 5, locators 4, readability 5,
independence 4. Both expected results have an assertion; no must finding.

Should I approve it with `pnpm aiqa automate-approve SD-101`? It commits the spec alone on a new local
`automate/SD-101` branch, which you push.
