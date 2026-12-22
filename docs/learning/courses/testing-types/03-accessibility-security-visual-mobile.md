# Testing types 3: accessibility, security, visual, mobile and cross-browser

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [Performance, load and chaos](02-performance-load-chaos.md)
- **Learning objectives:** by the end you can
  - explain accessibility and visual testing, and what each can and cannot catch automatically;
  - name the kinds of security testing ([SAST](../../glossary.md#sast), [DAST](../../glossary.md#dast), dependencies, secrets) and where each runs here;
  - explain mobile and cross-browser testing, and how this [repository](../../glossary.md#repository) covers devices and engines.

## Concept: accessibility and visual testing

### What it is

**Accessibility testing** checks that people with disabilities can use the product: with a keyboard
only, a screen reader, zoom, or low vision. [Automated](../../glossary.md#automation) tools such as **axe** check rules from the [WCAG](../../glossary.md#wcag)
standard (labels, contrast, roles); people check the rest. **Visual testing** compares a screenshot with
an approved baseline and fails when pixels differ by more than a tolerance.

### Why we need it

Accessibility is a legal requirement in many countries and part of quality for everyone. A layout [bug](../../glossary.md#bug) (a
button pushed off screen, overlapping text) passes every functional test; only a visual check sees it.

### Simple explanation

```ts
// Accessibility: axe on a page, WCAG 2.2 AA rules.
import AxeBuilder from '@axe-core/playwright';
test('/runs has no WCAG 2.2 AA violations', async ({ page }) => {
  await page.goto('/runs');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
});

// Visual: compare with the baseline; at most 1 % of pixels may differ.
await expect(page).toHaveScreenshot('login.png');
```

### Analogy

Accessibility testing is checking a building has ramps, lifts and braille signs, not only stairs. Visual
testing is comparing a new print of a poster with the approved proof.

### Diagram

```mermaid
flowchart LR
  P[page] --> AXE["axe: WCAG rules"]
  P --> KB["keyboard and screen-reader checks"]
  P --> SHOT[screenshot]
  SHOT --> CMP{"differs from baseline by more than 1 %?"}
  CMP -- yes --> DIFF["fail with a diff image"]
  CMP -- no --> OK[pass]
  AXE --> V{violations?}
  V -- yes --> FIX["fail: rule, element, how to fix"]
```

### Real-world example

A team's sign-up form had placeholder text but no labels. Sighted users were fine; screen-reader users
heard "edit text, edit text" and gave up. axe flagged every field on the first run.

### Enterprise and production example

Teams run axe on every page in [CI](../../glossary.md#ci) and test keyboard paths for key journeys. They do manual screen-reader checks
before releases, and make visual baselines in one fixed environment so rendering matches.

### In this repository

- `apps/web/tests/e2e/a11y.spec.ts`: axe on every page of the web app at WCAG 2.2 AA, in CI's `web` job;
  `packages/mobile-framework/tests/android/accessibility.spec.ts` for the Android app.
- The `a11y-audit` skill (`.claude/skills/`) adds keyboard and screen-reader checks to the automated ones.
- `packages/playwright-framework/tests/visual`: screenshot comparison with `maxDiffPixelRatio: 0.01` and a
  stylesheet that hides volatile parts (`screenshot.css`). Baselines are made and compared only in the
  Linux [Playwright](../../glossary.md#playwright) image (`ci.yml#visual`).
- `tests/locators/aria-snapshot.spec.ts` checks the page's accessibility tree as structure.

### When to use it and when not to

- axe on every page, in CI.
- Visual tests on stable, important screens, compared in one environment.
- Not visual tests on pages full of changing data without masking it.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                    |
| --------------------------------------------- | ------------------------------------------------ |
| axe finds many problems in seconds            | Automated rules catch only part of accessibility |
| Visual tests see what functional tests cannot | Baselines need care: fonts, data, animations     |

### Common mistakes

1. Treating "axe passes" as "accessible".
2. Visual baselines made on a laptop and compared on CI.
3. Raising the tolerance until the test always passes.

### Best practices

- Hide volatile parts (dates, ads) before screenshots.
- Fix accessibility violations; do not disable the rule.

### Production recommendations

Gate on new axe violations, review visual diffs as part of code review, and include people who use
assistive technology in testing key journeys.

### Told three ways

- **To a junior engineer:** check people can use the page with a keyboard and screen reader, and that it
  looks as approved.
- **To a senior engineer:** axe at WCAG 2.2 AA per page, manual keyboard and screen-reader checks, visual
  baselines in one image with volatile parts hidden.
- **In an interview:** "axe runs on every web app page at WCAG 2.2 AA in CI, and a skill adds keyboard and
  screen-reader checks. Visual baselines are made and compared only in our Linux Playwright image, with a
  1 % tolerance and volatile parts hidden by a stylesheet."

### Questions

- **Interview:** Can an automated tool prove a page is accessible?
  <details><summary>Answer</summary>No; it finds many rule violations, but people must check the rest.</details>
- **Coding:** Allow at most 1 % of pixels to differ.
  <details><summary>Answer</summary>`toHaveScreenshot({ maxDiffPixelRatio: 0.01 })`</details>
- **Scenario:** A visual test fails on CI only, everywhere by a few pixels. Why?
  <details><summary>Answer</summary>The baseline was made in a different environment; make it in the CI image.</details>

## Concept: security testing

### What it is

Security testing looks for weaknesses an attacker could use. **SAST** (static application security
testing) reads the source code for dangerous patterns. **DAST** (dynamic) attacks the running application,
for example with the [OWASP](../../glossary.md#owasp) Zed Attack Proxy (ZAP). **Dependency scanning** checks libraries for known vulnerabilities, and
**secret scanning** looks for keys and passwords committed to the repository. [API](../../glossary.md#api) security tests check
authorisation rules, such as the OWASP API Top 10.

### Why we need it

Most breaches use known weaknesses: an old library, a leaked key, an endpoint that skips an
authorisation check. Each has a cheap automated test.

### Simple explanation

```text
SAST          CodeQL and Semgrep read the code               security.yml#codeql, #semgrep
secrets       gitleaks reads the whole history               security.yml#gitleaks
dependencies  pnpm audit and OSV check known vulnerabilities  pnpm security:audit, security:osv
DAST          ZAP attacks the running order service, signed in  pnpm security:zap, ci.yml#dast
API rules     OWASP API Top 10 as specs                       tests/http/owasp-api-top10.spec.ts
```

### Analogy

SAST is reading the building's plans for weak walls; DAST is a locksmith trying the doors; dependency
scanning is checking the lock brand against recall lists; secret scanning is finding keys left under
the mat.

### Diagram

```mermaid
flowchart TB
  PR[pull request] --> SAST["CodeQL, Semgrep"]
  PR --> SEC[gitleaks]
  PR --> DEP["audit, OSV, licences"]
  STACK[running order service] --> DAST["ZAP, signed in"]
  STACK --> API["OWASP API Top 10 specs"]
  SAST --> GATE{required checks pass?}
  SEC --> GATE
  DEP --> GATE
```

### Real-world example

An API returned any customer's order to any signed-in user who changed the id in the [URL](../../glossary.md#url). Functional tests
always used the customer's own id. An authorisation test that asked for another customer's order found it.

### Enterprise and production example

Teams make SAST, secret and dependency scans required checks on every [pull request](../../glossary.md#pr), run DAST against
staging nightly, keep a threat model, and test authorisation for every role and resource.

### In this repository

- `.github/workflows/security.yml`: CodeQL, Semgrep and gitleaks; CodeQL, gitleaks and Semgrep are
  required checks on `main`.
- `pnpm security` runs the licence check, `pnpm audit` and the Open Source Vulnerabilities database (OSV); `scripts/zap.mjs` runs an authenticated
  ZAP scan in `ci.yml#dast`, against this repository's own order service only.
- `packages/data-framework/tests/http/owasp-api-top10.spec.ts` and the authorisation matrix test the API's
  rules; `tests/http/tls.spec.ts` checks [TLS](../../glossary.md#tls); `apps/web/tests/e2e/security.spec.ts` checks headers and
  sign-in.
- `packages/mobile-framework/src/masvs.ts` scans the Android app against the OWASP Mobile Application Security Verification Standard (MASVS) with MobSF.
- `docs/threat-model.md` and [ADR](../../glossary.md#adr) 0013 record the threats and the gates.

### When to use it and when not to

- SAST, secret and dependency scans on every change.
- DAST and authorisation tests against your own running services.
- Never DAST against a site you do not own or have permission to test.

### Advantages and disadvantages

| Advantages                                   | Disadvantages                             |
| -------------------------------------------- | ----------------------------------------- |
| Known weaknesses caught automatically, early | False positives need triage               |
| Authorisation tests catch the costliest bugs | Automated tools miss business-logic flaws |

### Common mistakes

1. Ignoring scanner findings until there are hundreds.
2. Testing authorisation only for the happy role.
3. Real secrets in test [fixtures](../../glossary.md#fixture).

### Best practices

- Test every role against every resource it must not reach.
- Use the `dev-only-` prefix for fake test credentials.

### Production recommendations

Gate merges on scans, triage findings within a set time, scan running services regularly, and pair
automated tests with periodic manual penetration tests.

### Told three ways

- **To a junior engineer:** scan the code, the libraries and the history, and attack your own app safely.
- **To a senior engineer:** CodeQL, Semgrep and gitleaks as required checks, audit and OSV, authenticated
  ZAP against our own service, OWASP API Top 10 and an authorisation matrix as specs.
- **In an interview:** "Every pull request runs CodeQL, Semgrep and gitleaks as required checks, plus
  dependency and licence checks. CI runs an authenticated ZAP scan against our own order service, and
  the data suites test the OWASP API Top 10 and an authorisation matrix per role."

### Questions

- **Interview:** SAST or DAST?
  <details><summary>Answer</summary>SAST reads the code; DAST attacks the running application.</details>
- **Coding:** Run the dependency and licence checks.
  <details><summary>Answer</summary>`pnpm security`</details>
- **Scenario:** A user can read another user's order by changing the id. Which test finds it?
  <details><summary>Answer</summary>An authorisation test asking for another user's resource (broken object-level authorisation, first in the OWASP API Top 10).</details>

## Concept: mobile and cross-browser testing

### What it is

**Cross-browser testing** runs the same tests in different browser engines: Chromium (Chrome, Edge),
Firefox and WebKit (Safari). **Mobile testing** covers phones: mobile web in a phone-sized browser, native
apps on an emulator or real device (Appium), and device clouds with many real phones.

### Why we need it

Browsers differ in how they render and what they support; a feature can work in Chrome and break in
Safari. Phones add small screens, touch, and their own apps and [operating systems](../../glossary.md#os).

### Simple explanation

```ts
// playwright.config.ts: the same specs in each engine, and in phone-sized browsers.
projects: [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  { name: 'mobile-safari', use: { ...devices['iPhone 14'] } },
],
```

```bash
pnpm test:mobile:fake   # the mobile framework against a fake driver: no emulator needed
pnpm test:mobile        # the Android app on the emulator (Appium and WebdriverIO)
```

### Analogy

Trying a recipe in a gas oven, an electric one and a fan oven, and in a camping stove (the phone): same
recipe, different results unless you check.

### Diagram

```mermaid
flowchart TB
  SPEC[one spec] --> CH[Chromium]
  SPEC --> FF[Firefox]
  SPEC --> WK[WebKit]
  SPEC --> BR["real Chrome and Edge (branded)"]
  SPEC --> MW["phone-sized: Pixel, iPhone"]
  APP[native Android app] --> EMU["emulator: Appium + WebdriverIO"]
  APP --> FAKE["fake driver: CI without an emulator"]
  APP --> CLOUD["device cloud (BrowserStack, LambdaTest)"]
```

### Real-world example

A date picker worked in Chrome and showed an empty box in Safari, which did not support the input type
the team used. A WebKit project in CI caught the next one like it.

### Enterprise and production example

Teams pick browsers and devices from their real users' analytics. They run the full suite on one engine and
[smoke tests](../../glossary.md#smoke-test) across all, and use a device cloud for phones they cannot keep in a drawer.

### In this repository

- `packages/playwright-framework/playwright.config.ts`: Chromium, Firefox and WebKit projects for the
  journeys and smoke tests, phone-sized projects, and branded Chrome and Edge in `ci.yml#branded`.
- `packages/mobile-framework`: screen objects, Appium and WebdriverIO against the Android emulator
  (`android.yml`), a fake driver for CI (`mobile-fake.yml`), and specs for mobile web.
- Cloud grids are opt-in (`AIQA_GRID=browserstack` or `lambdatest`), as `docs/cloud-grids.md` and ADR 0019
  explain.

### When to use it and when not to

- Smoke tests in every engine your users have; the full suite in at least one.
- A fake driver to keep mobile framework code tested in CI.
- Not every test on every device: pick by risk and by users.

### Advantages and disadvantages

| Advantages                                | Disadvantages                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Engine and device bugs found before users | More runs: time and cost multiply                                                        |
| One spec, many projects                   | Emulators and device clouds are slow and [flaky](../../glossary.md#flaky-test) to set up |

### Common mistakes

1. Only Chromium, because it is the default.
2. Desktop specs squeezed onto a phone viewport with no thought for touch.
3. Device-specific coordinates instead of element [locators](../../glossary.md#locator) on mobile.

### Best practices

- Accessibility identifiers first for mobile locators, as AGENTS.md says.
- Name projects by engine and device so failures say where they happened.

### Production recommendations

Review the browser and device list against analytics every quarter, keep a fast fake-driver suite, and run
real devices nightly or before releases.

### Told three ways

- **To a junior engineer:** run your tests in each browser and on phones, because they differ.
- **To a senior engineer:** Chromium, Firefox and WebKit projects plus branded channels, phone viewports,
  Appium on an emulator, a fake driver in CI, device clouds on demand.
- **In an interview:** "Journeys and smoke tests run in Chromium, Firefox and WebKit, with branded Chrome
  and Edge smoke runs and phone-sized projects. The Android app runs on an emulator through Appium and
  WebdriverIO, a fake driver keeps the framework tested in CI, and device clouds are opt-in."

### Questions

- **Interview:** Which engine is Safari?
  <details><summary>Answer</summary>WebKit.</details>
- **Coding:** Run only the Firefox project.
  <details><summary>Answer</summary>`playwright test --project=firefox`</details>
- **Scenario:** CI has no emulator. How is the mobile framework still tested?
  <details><summary>Answer</summary>Against the fake driver (`pnpm test:mobile:fake`).</details>

## Exercises

1. Run axe on a page of your choice and sort its findings by impact.
2. List which CI job runs each security tool in this repository.

## Hands-on lab

Run the SauceDemo smoke test in all three engines:
`pnpm --filter @aiqa/playwright-framework exec playwright test tests/smoke --project=chromium --project=firefox --project=webkit`,
and compare the timings in the report.

## Mini project

For one page of the web app, write a test plan covering accessibility, visual, security headers and two
browsers, naming the tool and the pass rule for each.

## Quiz

1. Which tool checks WCAG rules here? <details><summary>Answer</summary>axe.</details>
2. Which scan reads the whole [git](../../glossary.md#git) history for keys? <details><summary>Answer</summary>gitleaks.</details>
3. What drives the Android app? <details><summary>Answer</summary>Appium with WebdriverIO.</details>

## Flashcards

| Front           | Back                                          |
| --------------- | --------------------------------------------- |
| WCAG            | The accessibility standard axe checks against |
| Visual baseline | The approved screenshot a test compares with  |
| SAST            | Reads the code for weaknesses                 |
| DAST            | Attacks the running application               |
| WebKit          | Safari's engine                               |

## Summary

Accessibility tests check people can use the product; axe finds much and people check the rest. Visual
tests compare with baselines made in one environment. Security testing scans code, libraries and history
and attacks your own running services. Cross-browser and mobile testing run the same checks where your
users are.

## Revision

In a week, name the tool and CI job for each type in this chapter.

## See also

- [The course index](README.md).
- [`docs/testing-types.md`](../../../testing-types.md), the full list.
