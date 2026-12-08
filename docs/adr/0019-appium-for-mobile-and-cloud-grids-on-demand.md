# 0019. Appium for mobile, not Espresso or XCUITest directly; cloud grids on demand

Date: 2026-12-08. Status: accepted.

## Context

Phase 8 takes the mobile suite from one emulator to real devices and iOS. Two questions had to be
settled first: which automation layer the tests drive, and where real devices come from.

Android and iOS each have a native test framework that runs inside the app's own build. Appium sits
outside the app and drives those same engines (UiAutomator2 on Android, XCUITest on iOS) over
WebDriver.

|                     | Espresso (Android)                      | XCUITest (iOS)                    | Appium (both)                                                       |
| ------------------- | --------------------------------------- | --------------------------------- | ------------------------------------------------------------------- |
| Language            | Kotlin or Java, in the app's repository | Swift, in the app's Xcode project | TypeScript, here, with the same runner as every other suite         |
| Needs the source    | yes: the tests are built with the app   | yes                               | no: an .apk or .ipa is enough                                       |
| Speed and stability | fastest; waits for the app to be idle   | fast                              | slower (a network hop per command); waits are explicit              |
| Reaches outside     | the app only                            | the app, some system alerts       | the app, system dialogs, the notification shade, settings, WebViews |
| One suite, two OSes | no                                      | no                                | yes: screen objects keep the locators, specs stay the same          |
| Cloud grids         | as an instrumentation upload            | as a test bundle upload           | every vendor's Appium hub (BrowserStack, Sauce Labs, LambdaTest)    |

The real-device question has three answers: buy phones, run a device farm, or rent a vendor's grid.
None of the vendors is free beyond a short trial (checked 2026-12), and this is a portfolio project
with no budget.

## Decision

- **Appium for both platforms.** The apps under test are third-party builds (the WebdriverIO demo
  app, ApiDemos) with no source to compile tests into, and one TypeScript suite run by Playwright's
  runner keeps reports, retries, tags and the run history the same as the web and API suites. The
  speed cost is paid down by keeping one session per worker and relaunching the app between tests.
- **Espresso and XCUITest stay where they belong**: inside an app team's own repository, for fast
  component-level checks of their screens. This platform tests the app from the outside, as a user
  and as the operating system see it, and does not duplicate that layer.
- **Cloud grids on demand, never on a schedule.** One adapter (`packages/shared/src/grid.ts`) knows
  every vendor's hub, options and upload endpoint, and one switch (`AIQA_GRID`) moves a run there.
  The `Cloud grid` workflow runs only from "Run workflow", so a trial's minutes are spent when
  someone chooses to. The emulator stays the everyday device: nightly in Actions and on Jenkins.
- **Only portable specs go to a grid** (`@grid`). Specs that reshape the device through adb shell
  (slow network, screen size, memory pressure, process death) run on the emulator only, because the
  vendors do not allow adb shell; they skip on a grid with that reason.

- **React Native through UiAutomator2; Flutter not yet.** The demo app is a React Native app, and
  its `testID`s reach UiAutomator2 as accessibility IDs, so it needs no driver of its own. Flutter
  was tried on 8 Dec with a public Flutter sample (appium-flutter-server 0.0.33, MIT):
  - both Flutter drivers, `appium-flutter-driver` 4.5.0 and `appium-flutter-integration-driver`
    2.0.3, declare `appium ^3` as their peer, and this suite runs Appium 4;
  - through UiAutomator2 alone, the page source of the running Flutter app held no Flutter widget at
    all (3 KB: the Android window and an empty view), because Flutter builds its accessibility tree
    only for a screen reader.
    Flutter screens wait for a Flutter driver that supports Appium 4; adding one is a dependency
    change with its own decision.

## Consequences

- Locators must be accessibility IDs or resource IDs that both platforms can map; an iOS screen
  object is a second implementation of the same interface, not a second suite.
- A vendor account is a secret and a cost: adding one is adding its two secrets, nothing in code.
- Device conditions are proven on the emulator, not on real hardware; a real-device run proves the
  journeys. If a team later needs conditions on real phones, the vendors' own network-throttling
  options are the way, added to the adapter per vendor.
- If the project gains an app with source, Espresso or XCUITest tests would live beside it and report
  into the same history through JUnit files, without changing this suite.
