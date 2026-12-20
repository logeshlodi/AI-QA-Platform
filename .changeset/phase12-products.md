---
'@aiqa/reporting-engine': minor
'@aiqa/cli': minor
'@aiqa/web': minor
---

Several products in one run history. A run names its product with `AIQA_PRODUCT` (or the reporter's
`product` option); a run that names none belongs to `ai-qa-platform`, so existing histories read as
before, and an old SQLite history gains the column on open. `aiqa --product <name>` narrows any
history command to one product, and `aiqa products` prints every product side by side: runs, pass
rate, green runs, flaky tests, heals and the top failure category. The web app's new `/products` page
shows the same table, linked from `/kpis`, and `/runs?product=<name>` lists one product's runs, with
its CSV, Excel and e-mailed exports filtered the same way. New in `@aiqa/reporting-engine`:
`productAnalytics`, `productName`, `productOf`, `productsOf`, `runsOfProduct` and `DEFAULT_PRODUCT`.
