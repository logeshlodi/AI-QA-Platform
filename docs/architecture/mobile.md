# Architecture: mobile

How `packages/mobile-framework` is built, from the device to the spec, and what changes between a
laptop emulator, a pool of emulators and a vendor's real phone. The decisions behind it are in
[ADR 0019](../adr/0019-appium-for-mobile-and-cloud-grids-on-demand.md) and the
[mobile plan](../mobile-plan.md).

## Layers

Each layer only talks to the one below it. A spec never sees a selector or a capability.

```mermaid
flowchart TB
  SPEC[Specs: tests/android, tests/apidemos, tests/web]
  FIX["Fixtures: driver, app, screens, evidence (src/fixtures.ts)"]
  SCR[Screen objects: src/screens, one class per screen, healing locators]
  COND[Device helpers: conditions, a11y, performance, visual]
  DRV[Driver adapter: capabilities.ts, grid.ts in @aiqa/shared]
  SRV[Session: local Appium server per worker, or a vendor hub]
  DEV[Device: emulator, USB phone, pool, or a cloud device]
  SPEC --> FIX --> SCR --> DRV
  SPEC --> COND --> DRV
  FIX --> DRV --> SRV --> DEV
```

| Layer          | Owns                                                                                  | Does not                                     |
| -------------- | ------------------------------------------------------------------------------------- | -------------------------------------------- |
| Specs          | what the user does and sees, tags, budgets                                            | find elements, build capabilities            |
| Fixtures       | one session per worker, relaunching the app per test, evidence on failure             | assert                                       |
| Screen objects | locators (accessibility ID first), user actions, platform differences in lookups      | assert business outcomes                     |
| Device helpers | changing the device (network, screen, font, memory) and reading it (gfxinfo, meminfo) | leave a change behind: each returns its undo |
| Driver adapter | where the session opens and with which capabilities: local, pool slot or vendor grid  | know about screens or specs                  |

## Capabilities per platform

| Capability                               | Android emulator | Android pool | Cloud Android | iOS (cloud) |
| ---------------------------------------- | :--------------: | :----------: | :-----------: | :---------: |
| Screen objects and journeys (`@grid`)    |       yes        |     yes      |      yes      |  prepared   |
| adb shell: network, screen, font, memory |       yes        |     yes      |  no (vendor)  |     no      |
| Install builds, upgrade in place         |       yes        |     yes      |  no (upload)  |     no      |
| Screen recording, logcat per test        |       yes        |     yes      | vendor video  | vendor logs |
| Visual baselines                         |       yes        | one density  |      no       |     no      |
| Chrome and WebView contexts              |       yes        | left out (1) |      yes      |  prepared   |
| Fingerprint, SMS, offline, rotation      |       yes        |     yes      |  no (vendor)  |     no      |
| Traffic through the recording proxy      |       yes        |     yes      |      no       |     no      |
| System alerts behind one interface       |       yes        |     yes      |      yes      |  prepared   |

(1) The browser projects drive one device; a pool run leaves them out (`playwright.config.ts`).
"Prepared" means the screen objects pick iOS lookups (`Screen.byText` uses an XCUITest predicate,
`NativeAlert.LOCATORS` holds an Android and an iOS selector for each part of an alert)
and the grid adapter builds XCUITest sessions, but no iOS run has happened: there is no Mac, and a
vendor run needs an uploaded `.ipa`.

## Devices and sessions

- **One session per worker, kept for the worker's life.** Creating a session installs the
  UiAutomator2 server and takes seconds; between tests the app is stopped and started instead
  (`app.relaunch()`), so each test starts from the launch screen.
- **One device, one worker** by default: tests on a device cannot overlap.
- **A pool** (`AIQA_ANDROID_UDIDS=emulator-5554,emulator-5556`, booted by
  `pnpm mobile emulator --count 2`) gives one worker per device. `deviceSlot` gives each worker its
  device and its own UiAutomator2 system port, Chromedriver port and MJPEG port, so sessions never
  take over each other's device. Run it with `pnpm --filter @aiqa/mobile-framework test:pool`.
- **A grid** (`AIQA_GRID=browserstack | saucelabs | lambdatest`) opens the session on the vendor's
  hub with no local Appium; specs that need adb shell skip there.

## App builds

Every app is pinned in `src/apps.ts` by version, URL and SHA-256, downloaded by `pnpm mobile apps`
and never committed. A file whose hash differs is refused. The demo app's previous release
(`demoPrevious`, same package and signing key) is pinned too, for the upgrade test. For a grid the
pinned file is uploaded (`pnpm mobile grid-upload`) and the vendor's id is passed as `AIQA_GRID_APP`.
The same file is what the MASVS scan checks (`pnpm mobile masvs`).

## Environments

| Switch                      | Effect                                                    |
| --------------------------- | --------------------------------------------------------- |
| nothing set                 | the AVD `aiqa_api34`, booted by Appium if not running     |
| `AIQA_ANDROID_UDID`         | one named device: a USB phone or a running emulator       |
| `AIQA_ANDROID_UDIDS`        | a pool, one worker per device                             |
| `AIQA_GRID` (+ vendor keys) | a cloud device; `AIQA_GRID_DEVICE`, `_OS_VERSION`, `_APP` |
| `CI`                        | longer timeouts, a retry, video on retry only             |

## Evidence

On a failure the `evidence` fixture attaches the screenshot, the UI tree, the device log (only this
test's lines: the log is drained when the test starts), the Appium server log and the video. On a
grid the vendor's dashboard holds the video and logs for the session, named after the project.

## Device features and conditions

What a user's phone does to the app, each set for one test and undone after it (`src/conditions.ts`,
and `resetDeviceSettings` when a session starts or a test fails, in case an undo never ran):

| Condition                               | How                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| EDGE and 3G                             | `mobile: networkSpeed`                                                       |
| Offline and back                        | `svc wifi` and `svc data`; Android's connectivity says when it is back       |
| Small phone, tablet, densities          | `wm size`, `wm density`                                                      |
| Rotation                                | auto-rotate off, `user_rotation`; the app locks portrait, the test checks it |
| Memory pressure, process death          | `am send-trim-memory`, `am kill` after leaving the app                       |
| Largest font, dark theme, battery saver | `settings`, `cmd uimode`, `cmd power` with the battery reported unplugged    |
| Fingerprint                             | a PIN, Settings' setup, the emulator's sensor (`mobile: fingerprint`)        |
| SMS one-time code                       | `mobile: sendSms`, read back from the notification                           |
| The app's traffic                       | a local proxy (`src/traffic.ts`) set as Android's global proxy               |

Not covered, and why: the camera and QR codes (the demo app has no screen that uses the camera);
insecure storage, certificate pinning and root detection (they need a rooted image; left out by
decision); Flutter through its own Appium drivers (both need Appium 3; this suite is on Appium 4).
