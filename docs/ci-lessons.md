# Lessons from CI

Getting one test suite green on one laptop is not the same as getting it green in three CI systems
that share that laptop. This page collects what the Android, load and pipeline work of
Mobile Sprint M3 (24 to 30 Nov 2026) turned up: each a real failure, the evidence that found its
cause, the fix, and how the fix was proven. The full log, with run numbers, is in
[`STATUS.md`](STATUS.md).

The setup they happened in: one Windows laptop (4 cores, 32 GB) runs a Jenkins service and an Azure
DevOps agent service, at the time both building every push (since 30 Nov Azure DevOps runs nightly
and by hand instead), plus Docker Desktop for the order stack. A file lock
(`scripts/ci-lock.mjs`) keeps them to one build at a time. GitHub Actions runs the same suites on its
own Linux runners.

## The pattern behind most of them

Nearly every failure below passed on the laptop and failed in CI, for one of three reasons:

1. **The environment changed under the test.** Apps updated themselves, a cache held a stale value,
   a container came back on its own. The fix is to pin or refresh the thing that moved, never to
   wait longer for it.
2. **CI was slower, and the test assumed a speed.** A service has no desktop, so the emulator renders
   in software at two to three times the cost. The fix is timeouts that say what CI needs, and
   cutting work CI does not need.
3. **Two builds shared one machine.** The lock solved the obvious clash and created new failure
   modes: a lock outliving its build, memory exhausted by things outside any build.

## Mobile

| Symptom                                                                                          | Evidence that found the cause                                                                                                                                                   | Fix                                                                                                                                            | Proof                                                                                        |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Every Chrome test: "No Chromedriver found that can automate Chrome 158", with the driver present | Reading appium-chromedriver's source: it runs only drivers whose SHA-256 is on the list it ships, or in a per-user trust store. The list stopped at 158.0.8127.36; ours was .88 | `pnpm mobile chromedriver` records each driver it has verified (MD5 from Google's storage, then `--version`) in Appium's trust store           | Chrome tests green in the next run; unit tests compare the store path with Appium's own code |
| WebView tests: "No Chromedriver ... Chrome '157'" mid-run, after the driver step saw 113         | `dumpsys webviewupdate` on the emulator: the Play Store had updated the WebView during the suite, with no sign-in                                                               | The test emulator switches the Play Store off after boot, so versions stay what the driver step saw                                            | Play Store disabled after a headless boot; WebView green in every pipeline since             |
| Location test read 39.24, -123.15 for a whole minute after setting Bengaluru                     | Broadcasting to the Appium Settings app by hand: it answers with its cached fix until asked to refresh                                                                          | Set, then `mobile: refreshGpsCache`, then read, retried                                                                                        | By hand: stale before the refresh, correct after; the test passed headless in 9.5 s          |
| Android stage over an hour; every test waited out its timeout                                    | A screenshot from the service session: "System UI isn't responding" over the app. A Windows service has no desktop, so a windowed emulator crawled                              | Headless emulator on the software renderer; Android's error dialogs switched off; the device check fails at once if anything covers the screen | Stage under 15 min, no dialog since                                                          |
| Storage, drag and WebView tests timed out only in CI                                             | Step timings in the logs: a relaunch plus two deep links took over 90 s on the headless emulator, against 30 s on the laptop                                                    | CI-only timeouts (180 s per test, 30 s per check, 120 s for the UiAutomator2 server); no screen recording on every CI test, retries only       | 72 of 72 in 13.3 min in Jenkins #53, against 34.8 min the morning before                     |
| One gesture test failed on GitHub only                                                           | The error context: the logo was on screen, its caption just below the fold on that emulator                                                                                     | Scroll until the caption shows, which brings the logo with it                                                                                  | Passed on the laptop's emulator, then in GitHub Android #9                                   |

## Load

| Symptom                                                                              | Evidence that found the cause                                                                                                                                                     | Fix                                                                                                                                                                                   | Proof                                                                          |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| k6 stress failed: end-to-end p95 6.9 s against 2 s, with every order still confirmed | Re-running on the laptop: 53 orders a second against 132 recorded before. `docker stats`: an idle kind cluster on 1.5 to 3.5 CPUs, RabbitMQ on 2 to 3 CPUs with every queue empty | Kind cluster paused; RabbitMQ's Erlang busy-waiting off (`+sbwt none`); `pnpm perf:load` warns when other containers share Docker                                                     | Every stress threshold held: 14,461 orders, all confirmed, 0 failed requests   |
| Same failure, by design                                                              | The stress profile exists to go past what the machine can serve, so a latency target there fails on capacity, not correctness                                                     | Stress gates on correctness (failed requests, confirmed orders, endpoints under 1 s); the end-to-end time is measured and kept in the run history. Smoke and load keep the 2 s target | Stress green in Jenkins and Azure DevOps; its numbers trend in the run history |

The design point generalises: **a test should fail on what it exists to check.** A capacity test
that fails because the machine has less capacity than last week tells you nothing new; the trend
does. Correctness under overload, on the other hand, is exactly what stress should guard.

## Pipelines on a shared machine

| Symptom                                                                                  | Evidence that found the cause                                                                                                                                                           | Fix                                                                                                                                                                             | Proof                                                          |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Azure DevOps waited 34 min on "Wait for the machine"                                     | `ci-lock status`: held by `jenkins-40`, a build Jenkins showed as aborted. Aborting twice force-kills Jenkins' post steps, the release among them                                       | The machine is freed first in the final steps, before the reports; the lock's expiry matches the pipelines' 210-minute limit                                                    | Lock released at the start of post in every run since          |
| A run abandoned: "We stopped hearing from agent"                                         | Docker restarted mid-run and brought the kind cluster back (exit 137 plus restart on failure); the emulator then booted into a machine with a few GB left, at 99% CPU                   | Cluster restart policy `no`; `pnpm mobile doctor` fails when less than 5 GB is free before an emulator boots; `.wslconfig` caps Docker's VM at 12 GB and returns freed memory   | Next run green; Jenkins #53 ran every stage in 28.8 min        |
| The next run waited on the abandoned run's lock                                          | An abandoned run never reaches its release step                                                                                                                                         | `ci-lock acquire` takes over at once from an earlier build of the same system (`ado-51` when `ado-52` asks): each system runs one build at a time                               | Unit tests for the rule; no wait on a dead build since         |
| Lock held by `ado-60` with nothing running                                               | Agent's worker log: "Agent Shutdown ... OperatingSystemShutdown" during UI specs, every later step skipped, `always()` too; System log event 1074: Windows restarted itself (11:12 UTC) | A lock taken before the machine last started is taken over at once (a restart ends every build); `ci-lock status` marks it stale                                                | Unit test; `claude-check` took over `ado-60`'s lock on its own |
| The Azure DevOps nightly did not start at 02:00                                          | "Scheduled runs" showed none this week: with `trigger: none`, a push no longer reaches the pipeline, so it never re-read the YAML and never saw the new `schedules:` block              | "Sync schedules" in the pipeline's Scheduled runs (reads the YAML on `main`); do it once whenever the schedule or trigger block changes                                         | Seven runs listed, from 2 Dec 02:00 IST                        |
| The Linux Azure DevOps pipeline failed in its first second, both times                   | "No hosted parallelism has been purchased or granted"; Microsoft's request form is retired, and the free grant now comes only with Azure billing set up                                 | Pipeline disabled: GitHub Actions runs the same Linux suites free; the Windows pipeline covers Azure DevOps                                                                     | No more failed runs on push                                    |
| `pnpm report:allure` failed on the laptop: "'D:\Workspace\Playwright' is not recognized" | The checkout's folder has a space in its name; the script started `node_modules\.bin\allure.cmd` through a shell (`shell: true` on Windows), which split the path at the space          | Run each tool's JavaScript entry point with Node itself (`process.execPath`, `node_modules/allure/cli.js`), no shell; the same fix in the review script and the after-edit hook | The same run green on the laptop, path unchanged               |

## What to keep doing

- **Read the source before guessing.** The Chromedriver and the location bugs were both settled by
  reading what Appium actually does, not by retrying with longer waits.
- **Reproduce the CI conditions, not just the test.** Headless emulator, `CI=true`, the same machine
  load: several fixes were proven on the laptop only after running it the way the pipeline does.
- **Make the environment say what is wrong.** A device check that names a dialog, a load test that
  names the containers beside it, a doctor that names the memory: each turns an hour of digging
  into a line in the log.
- **Write down what happened, with numbers.** The run history and `STATUS.md` are why this page
  could be written at all.
