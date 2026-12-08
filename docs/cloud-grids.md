# Cloud device and browser grids

Phase 8 runs the same tests on real devices and on iOS through three vendors: BrowserStack, Sauce
Labs and LambdaTest. One adapter, `packages/shared/src/grid.ts`, knows where each vendor
opens a session and which of its options to send; screen objects, flows and specs do not change.

## Credentials

Each vendor gives a username and an access key (its account settings page). They are read from the
environment only, as CI secrets or in your shell:

| Vendor       | Variables                                                               |
| ------------ | ----------------------------------------------------------------------- |
| BrowserStack | `BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY`                      |
| Sauce Labs   | `SAUCE_USERNAME`, `SAUCE_ACCESS_KEY`, `SAUCE_REGION` (if not us-west-1) |
| LambdaTest   | `LT_USERNAME`, `LT_ACCESS_KEY`                                          |

A missing variable stops the run with its name, before anything is sent to the vendor. Anything the
adapter prints goes through `redactGrid`, so an access key never reaches a log.

## Native apps (Appium)

`appiumGrid(provider, target)` returns what WebdriverIO's `remote()` needs: the vendor's hub
(`hub.browserstack.com`, `ondemand.<region>.saucelabs.com`, `mobile-hub.lambdatest.com`), the
credentials, and W3C capabilities with the vendor's own block (`bstack:options`, `sauce:options`,
`lt:options`). Android uses UiAutomator2 and iOS XCUITest, as on the laptop. The app is uploaded to
the vendor once per build, and its id (`bs://…`, `storage:filename=…`, `lt://…`) is `AIQA_GRID_APP`.

## Web pages (Playwright)

`playwrightGrid(provider, target)` returns `connectOptions` for a Playwright project: BrowserStack
and LambdaTest serve Playwright over a WebSocket, with the local Playwright version passed so the
grid runs the same one. Sauce Labs runs Playwright only through its own runner, saucectl, so the
adapter refuses to build an endpoint for it and points here; Sauce Labs is used for native apps.

## Running it

`.github/workflows/cloud-grid.yml` runs on demand only (Actions, "Cloud grid", "Run workflow"): grid
minutes count against the vendor's plan. Pick the vendor, the suite and, for native runs, the device:

- **native** uploads the pinned demo app (`pnpm mobile grid-upload <vendor>`, SHA-256 checked first)
  and runs the specs tagged `@grid` (sign-in, navigation, form controls) on the vendor's phone. Specs
  that change the device through adb shell (slow network, screen size, memory) skip there: the
  vendors do not allow it. Paste an app id into "app" to reuse an earlier upload, or an iOS build.
- **web** runs the SauceDemo smoke and journey specs in Chromium, Firefox and WebKit (WebKit on a
  Mac) on BrowserStack or LambdaTest.

On your own machine the same switch works: set `AIQA_GRID` and the vendor's two variables, then

```bash
pnpm mobile grid-upload browserstack           # prints the app id
AIQA_GRID_APP=bs://... pnpm --filter @aiqa/mobile-framework exec playwright test --project=android --grep @grid
pnpm --filter @aiqa/playwright-framework exec playwright test --project=grid-chromium
```

Without `AIQA_GRID` nothing changes: the emulator, the local Appium server and the local browsers.

## What is proven where

The adapter's unit tests (`packages/shared/tests/grid.test.ts`) check every vendor's hub,
capabilities, upload endpoint and WebSocket endpoint with made-up credentials and a fake `fetch`, so
they run in CI without an account. The runs on the vendors' devices need the secrets above.
