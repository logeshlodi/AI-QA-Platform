# Playwright 7: accessibility, visual, component and performance checks

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Advanced
- **Prerequisites:** [Playwright 6: running at scale](06-at-scale.md)
- **Learning objectives:** by the end you can
  - check a page against [WCAG](../../glossary.md#wcag) with axe-core, and know what axe cannot check;
  - write visual comparisons with stable baselines;
  - test components on their own with `mount`, and measure page performance against a budget.

## Concept: accessibility checks

### What it is

**Accessibility** means people with disabilities can use the page: with a screen reader, a keyboard
only, zoomed text or limited colour vision. **WCAG** (Web Content Accessibility Guidelines) sets the
rules, at levels A, AA and AAA. **axe-core** is an open-source engine that checks a page against many
of those rules automatically; `@axe-core/playwright` runs it inside a test.

### Why we need it

Many users rely on assistive technology, and many countries require accessible public and commercial
sites by law. [Automated](../../glossary.md#automation) checks catch the common faults (missing labels, low contrast, wrong roles)
on every change, cheaply.

### Simple explanation

```ts
import AxeBuilder from '@axe-core/playwright';

test('the login page has no WCAG 2.1 AA violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});
```

axe finds roughly a third to a half of accessibility problems. The rest need a person: is the
keyboard order sensible, does the screen reader announce changes, is the text clear?

### Analogy

A building inspector's checklist: ramps, door widths, handrail heights. The checklist catches the
measurable things. Whether a wheelchair user can actually get from the door to the lift still needs
someone to try it.

### Diagram

```mermaid
flowchart LR
  P[Page or component] --> AX[axe-core: WCAG rules by tag]
  AX --> V{Violations?}
  V -- none --> K[Keyboard and screen-reader checks by a person]
  V -- some --> F[Fail with the rule id and the element]
```

### Real-world example

A sign-up form's error messages were red text with no label. axe flagged the missing labels and the
contrast. A keyboard test then found that focus jumped past the "Accept terms" box.

### Enterprise and production example

Teams run axe on every page and component in [CI](../../glossary.md#ci), fail the build on serious violations, and keep a
list of accepted ones with an owner and a date. Manual audits with screen readers happen before major
releases, and the a11y-audit skill here turns findings into issues and tests.

### In this repository

- [`tests/features/accessibility.spec.ts`](../../../../packages/playwright-framework/tests/features/accessibility.spec.ts)
  checks the login page for critical violations against WCAG 2.1 A and AA.
- [`packages/dashboard/tests/components/a11y.spec.ts`](../../../../packages/dashboard/tests/components/a11y.spec.ts)
  checks every component story against WCAG 2.2 AA.
- `tests/locators/aria-snapshot.spec.ts` checks the accessibility tree with `toMatchAriaSnapshot`.
- The [a11y-audit skill](../../../../ai-kit/skills/a11y-audit/SKILL.md) adds the keyboard and
  screen-reader checks.

### When to use it and when not to

- Run axe on every page and component, in CI.
- Do not treat "no axe violations" as "accessible": add keyboard and screen-reader checks.

### Advantages and disadvantages

| Advantages                                     | Disadvantages                                          |
| ---------------------------------------------- | ------------------------------------------------------ |
| Common faults caught on every change, for free | Finds only part of the problems                        |
| Clear rule ids and elements in the failure     | A violation on a third-party widget may be hard to fix |

### Common mistakes

1. Excluding failing rules to make the test pass, with no owner or date.
2. Running axe before the page has rendered its content.
3. Checking only the home page.

### Best practices

- Choose the WCAG tags you [commit](../../glossary.md#commit) to, and check every page and component against them.
- Use role [locators](../../glossary.md#locator) in all tests: if `getByRole` cannot find an element, a screen reader may not either.

### Production recommendations

Fail CI on new violations, track accepted ones in a list with owners, and schedule manual audits.
Check the WCAG level your country's law asks for.

### Told three ways

- **To a junior engineer:** run axe on the page and expect no violations; then try the page with only a keyboard.
- **To a senior engineer:** axe by WCAG tag on every page and component in CI, accepted violations
  tracked, manual audits for what automation cannot see.
- **In an interview:** "I run axe-core through @axe-core/[playwright](../../glossary.md#playwright) with the WCAG tags we commit to, on
  pages and every component story, and add keyboard and screen-reader checks. Here the dashboard checks
  every story against WCAG 2.2 AA."

### Questions

- **Interview:** What can axe not check?
  <details><summary>Answer</summary>Whether the keyboard order makes sense, whether announcements are
  useful, and whether the content is clear, among others.</details>
- **Coding:** Check only the `#main` region.
  <details><summary>Answer</summary>`new AxeBuilder({ page }).include('#main').analyze()`</details>
- **Scenario:** A violation is in a third-party chat widget. What do you do?
  <details><summary>Answer</summary>Report it to the vendor, exclude that widget with a comment, an
  owner and a date, and keep checking the rest.</details>

## Concept: visual comparison

### What it is

`await expect(locator).toHaveScreenshot('name.png')` takes a screenshot and compares it with a saved
**baseline** image, pixel by pixel. The first run creates the baseline; later runs fail when the
picture differs by more than an allowed amount.

### Why we need it

Some [bugs](../../glossary.md#bug) are only visible: a button pushed off the screen, overlapping text, a missing icon. A
functional test can pass while the page looks broken.

### Simple explanation

```ts
await expect(page.locator('.login_wrapper-inner')).toHaveScreenshot('login-form.png', {
  animations: 'disabled',
  mask: [page.getByTestId('clock')], // hide what changes on every load
});
```

Update baselines on purpose: `npx playwright test --update-snapshots`. Baselines differ between
[operating systems](../../glossary.md#os) and browsers, because fonts render differently, so make and compare them on the
same system, usually a Docker image.

### Analogy

Spot-the-difference puzzles. You lay the new picture over the old one and circle what changed. A
clock on the wall that moves every time is not a difference you care about, so you cover it.

### Diagram

```mermaid
flowchart LR
  S[Screenshot now] --> C{Compare with baseline}
  B[(Baseline image, same OS and browser)] --> C
  C -- within maxDiffPixelRatio --> P[Pass]
  C -- differs --> F["Fail: expected, actual and diff images in the report"]
  F --> U{Intended change?}
  U -- yes --> UPD[--update-snapshots, review, commit]
```

### Real-world example

A [CSS](../../glossary.md#css) refactor moved the checkout button 40 pixels down, below the fold on small laptops. Every
functional test passed; the visual test failed with a diff image that showed it at once.

### Enterprise and production example

Teams keep visual tests for a few key screens and components, run them in a fixed Docker image, and
review baseline changes in the [pull request](../../glossary.md#pr) like code. Some use hosted services for many browsers;
Playwright's built-in comparison is free and enough for most.

### In this repository

- [`tests/visual/login.visual.spec.ts`](../../../../packages/playwright-framework/tests/visual/login.visual.spec.ts)
  compares the login form with its baseline; the config allows a 1 % pixel difference and applies
  `tests/visual/screenshot.css` to hide what changes on its own (elements marked `data-visual="volatile"`).
- Baselines are made in the Playwright Docker image. In CI only the visual job compares them
  (`PW_VISUAL=1`), in that same image, so fonts match.
- `pnpm --filter @aiqa/playwright-framework snapshots:update` refreshes them.

### When to use it and when not to

- For layouts and components where how it looks is the requirement.
- Not for content that changes all the time, unless it is masked.
- Not as a substitute for functional [assertions](../../glossary.md#assertion).

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                      |
| ------------------------------------------------- | -------------------------------------------------- |
| Catches layout and styling bugs nothing else sees | Baselines per OS and browser to maintain           |
| The diff image explains the failure               | Dynamic content causes false failures until masked |

### Common mistakes

1. Comparing a screenshot made on Windows with a baseline made on Linux.
2. Updating baselines without looking at the diff.
3. Full-page screenshots of pages full of changing data.

### Best practices

- Screenshot the region that matters, not the whole page.
- Wait for fonts (`document.fonts.ready`) and disable animations.
- Mask or style away dynamic content.

### Production recommendations

Generate and compare baselines in one Docker image, run visual tests in one CI job, and require a
review of every baseline change.

### Told three ways

- **To a junior engineer:** `toHaveScreenshot` compares the page with a saved picture; update it only
  when the change is intended.
- **To a senior engineer:** regional screenshots, masks, a style sheet for volatility, baselines made
  and compared in one image, reviewed like code.
- **In an interview:** "I use toHaveScreenshot on key regions with animations off and masks for
  dynamic content, with baselines made and compared in the Playwright Docker image. Here only the
  visual CI job compares them, with a 1 % tolerance and a style sheet that hides volatile elements."

### Questions

- **Interview:** Why do baselines differ between machines?
  <details><summary>Answer</summary>Fonts and anti-aliasing render differently per operating system
  and browser.</details>
- **Coding:** Hide a timestamp from a screenshot.
  <details><summary>Answer</summary>`toHaveScreenshot({ mask: [page.getByTestId('timestamp')] })`</details>
- **Scenario:** Visual tests fail on every developer's laptop but pass in CI. Why?
  <details><summary>Answer</summary>The baselines were made in the Linux image; laptops render
  differently. Run visual tests in the same image.</details>

## Concept: component testing

### What it is

A **component test** mounts one piece of the [user interface](../../glossary.md#ui) (a table, a chart, a form) on its own,
in a real browser, and tests it there. Playwright's `mount` [fixture](../../glossary.md#fixture) renders a component or a prepared
"story" of it in a page.

### Why we need it

Testing every state of a table through the whole app means signing in and creating data each time.
Mounted alone, the table can be shown empty, full, sorted or erroring in milliseconds.

### Simple explanation

```ts
test('an empty table says so', async ({ mount, page }) => {
  await mount('results-table--empty'); // a story: the component with prepared data
  await expect(page.getByText('No runs yet')).toBeVisible();
});
```

The same mounted stories can be checked with axe and with `toHaveScreenshot`.

### Analogy

Testing a car's headlights on a bench before fitting them. You can try every bulb and switch
position in a minute, without driving at night.

### Diagram

```mermaid
flowchart LR
  ST[Stories: a component in each state] --> M[mount in a real browser]
  M --> F[Functional assertions]
  M --> A[axe: accessibility]
  M --> V[toHaveScreenshot: visual]
```

### Real-world example

A team's date picker had 30 states (ranges, disabled days, locales). Component tests covered all 30
in under a minute; three [E2E](../../glossary.md#e2e) tests checked it inside the booking flow.

### Enterprise and production example

Design-system teams test every component and state in isolation, publish the stories, and run
accessibility and visual checks on each. Product teams then need far fewer E2E tests.

### In this repository

[`packages/dashboard`](../../../../packages/dashboard) uses Playwright's stories model "with no
component-testing package, only the built-in `mount` fixture driving the gallery that Vite serves".
Its specs (`tests/components`) cover tables, the chart and [shell](../../glossary.md#terminal), and chat, with accessibility and
visual checks per story. `pnpm test:components` runs them.

### When to use it and when not to

- For components with many states, and for design systems.
- Not for whole journeys: keep a few E2E tests for those.

### Advantages and disadvantages

| Advantages                                  | Disadvantages                                     |
| ------------------------------------------- | ------------------------------------------------- |
| Every state, fast, in a real browser        | Does not prove the component works inside the app |
| One story feeds functional, a11y and visual | Stories must be kept in step with the component   |

### Common mistakes

1. Mocking so much that the component under test is not really rendered.
2. Duplicating every E2E case as a component test, or the reverse.

### Best practices

- One story per meaningful state; name stories for the state.
- Run axe and screenshots on the same stories.

### Production recommendations

Make component stories part of the [definition of done](../../glossary.md#definition-of-done) for UI work, and run them on every pull
request; they are fast enough.

### Told three ways

- **To a junior engineer:** mount one component on its own and test each of its states.
- **To a senior engineer:** stories per state, mounted in a real browser, reused for a11y and visual
  checks; E2E only for journeys.
- **In an interview:** "I test components in isolation with mount, one story per state, and reuse the
  stories for axe and visual checks. Here the dashboard uses Playwright's built-in mount over a Vite
  gallery, no extra package."

### Questions

- **Interview:** Component test or E2E test for a table's sorting?
  <details><summary>Answer</summary>A component test for every sort case; one E2E check that sorting
  works in the app.</details>
- **Coding:** Mount a story and check it has no axe violations.
  <details><summary>Answer</summary>`await mount(story); const r = await new AxeBuilder({ page }).include('#root').analyze(); expect(r.violations).toEqual([]);`</details>
- **Scenario:** Component tests pass but the page is broken. Why?
  <details><summary>Answer</summary>The component gets different data or styles in the app; keep an
  E2E test of the journey.</details>

## Concept: performance checks

### What it is

Checks that a page is fast enough for a user. The main ones are the **Core Web Vitals**: LCP (Largest
Contentful Paint, when the main content appears) and CLS (Cumulative Layout Shift, how much the page
jumps). Others are the time to first byte, page weight, memory, and a Lighthouse audit score.

### Why we need it

Slow pages lose users. A change that adds a 2 [MB](../../glossary.md#mb) image or a slow script passes every functional
test. A budget in a test catches it on the pull request.

### Simple explanation

A test loads the page, reads the browser's performance numbers, and compares them with a budget:

```ts
const vitals = await collectWebVitals(page);
expect(vitals.lcp_ms).toBeLessThan(4000);
expect(vitals.cls).toBeLessThan(0.25);
```

Throttling the network and [CPU](../../glossary.md#cpu) shows the page on a slow phone. Lighthouse gives a fuller audit with
scores. These are single-user checks; load testing many users is a different tool (k6).

### Analogy

A bathroom scale for the page. You weigh it after every meal (change), and you notice at once when it
puts on two kilos, long before the clothes stop fitting.

### Diagram

```mermaid
flowchart LR
  L[Load the page] --> WV[Web Vitals: LCP, CLS, FCP, TTFB]
  L --> PW[Page weight: bytes by type]
  L --> MEM[Memory after a journey]
  L --> LH[Lighthouse audit]
  WV & PW & MEM & LH --> B{Within budget?}
  B -- no --> F[Fail, with the numbers]
  B -- yes --> H[Record in history to spot drift]
```

### Real-world example

A marketing team added a video to the home page. The page-weight test failed on the pull request:
the page grew from 1.2 MB to 9 MB. The video was changed to load on click.

### Enterprise and production example

Teams set budgets per page in CI, record the numbers on every run, and alert on drift. Real-user
monitoring in [production](../../glossary.md#production) measures what actual users get, which lab tests cannot fully predict.

### In this repository

- [`tests/performance`](../../../../packages/playwright-framework/tests/performance) holds
  `web-vitals.spec.ts`, `page-weight.spec.ts`, `throttled.spec.ts` and `memory.spec.ts`; they run in
  the `perf` project with `pnpm test:perf`.
- The Web Vitals budget is Google's "poor" threshold, because the demo sites are reached over the
  internet. So the test "catches a page that became slow, not a slow connection". The history keeps
  every value, and `aiqa perf` flags drift.
- `tests/audits/lighthouse.spec.ts` runs Lighthouse (`pnpm test:lighthouse`).
- [Performance](../../07-performance.md) covers load testing with k6.

### When to use it and when not to

- Budgets for the key pages, on every pull request or nightly.
- Not load testing: one browser cannot show how the server behaves under many users.
- Not exact thresholds for sites you reach over the public internet: allow for the network.

### Advantages and disadvantages

| Advantages                                      | Disadvantages                                 |
| ----------------------------------------------- | --------------------------------------------- |
| Slowdowns caught on the change that caused them | Lab numbers vary with the machine and network |
| History shows drift over weeks                  | A loose budget catches only big regressions   |

### Common mistakes

1. Budgets so tight that the test is [flaky](../../glossary.md#flaky-test) on shared CI machines.
2. Measuring with a warm cache only.
3. Calling a single-user measurement a load test.

### Best practices

- Run performance tests alone (`--workers=1`), so other tests do not slow them.
- Record every value, and alert on trends as well as on budget breaches.

### Production recommendations

Pair lab budgets in CI with real-user monitoring in production, and keep load testing in a separate,
scheduled job against your own services only.

### Told three ways

- **To a junior engineer:** measure how fast the page loads and fail if it passes a limit.
- **To a senior engineer:** Web Vitals, weight, memory and Lighthouse with realistic budgets, run
  alone, recorded for drift; load is a separate concern.
- **In an interview:** "I measure Core Web Vitals, page weight and memory in Playwright against budgets,
  run them in a separate project with one worker, and record history to catch drift. Here the perf
  project does that, Lighthouse runs as an audit, and k6 handles load."

### Questions

- **Interview:** What does CLS measure?
  <details><summary>Answer</summary>How much the page layout shifts while it loads.</details>
- **Coding:** Show the page as on a slow phone.
  <details><summary>Answer</summary>Slow the network and the CPU before loading the page:
  `throttled.spec.ts` uses this [repository](../../glossary.md#repository)'s `throttle(page, { network: 'slow-4g', cpuSlowdown: 4 })`.</details>
- **Scenario:** LCP doubled overnight with no code change. What do you check?
  <details><summary>Answer</summary>The environment (the CI machine, the network, the server) and the
  history for a trend, before blaming the page.</details>

## Exercises

1. Pick three pages of an app you know and choose which quality checks each needs.
2. Write a mask list for a dashboard screenshot.

## Hands-on lab

Run `pnpm --filter @aiqa/playwright-framework exec playwright test tests/features/accessibility.spec.ts`,
then `pnpm test:components` and `pnpm test:perf`. Read each report and write down one number or finding
from each.

## Mini project

Add an axe check and a visual check for SauceDemo's cart page. Mask anything that changes, and
make the baseline in the Playwright Docker image.

## Quiz

1. Which engine checks WCAG rules automatically? <details><summary>Answer</summary>axe-core.</details>
2. Where should visual baselines be made? <details><summary>Answer</summary>On the same OS and browser that compares them, usually a Docker image.</details>
3. What fixture mounts a component? <details><summary>Answer</summary>`mount`.</details>

## Flashcards

| Front              | Back                                       |
| ------------------ | ------------------------------------------ |
| WCAG               | The accessibility rules, levels A, AA, AAA |
| `toHaveScreenshot` | Compare with a baseline image              |
| Story              | A component prepared in one state          |
| LCP                | When the largest content appears           |
| Performance budget | A limit a page must stay under             |

## Summary

Check accessibility with axe on every page and component, and add the human checks it cannot do.
Compare screenshots of key regions with baselines made in one image. Test components alone, state by
state. Measure performance against budgets and watch the history.

## Revision

In a week, name from memory one thing each of the four checks catches that functional tests miss.

## See also

- [Playwright 6: running at scale](06-at-scale.md).
- Next in the course: Playwright 8, architecture, [MCP](../../glossary.md#mcp) and self-healing.
- [UX testing](../../../ux-testing.md); [Web and component testing](../../12-web-and-component-testing.md); [Performance](../../07-performance.md).
