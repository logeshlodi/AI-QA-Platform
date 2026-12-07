# UX testing

The `ux` Playwright project checks how a page works for people, not only whether it works: at every
screen size, in both themes, by keyboard alone, zoomed, with the user's own text spacing, translated
and mirrored. The checks are one package, `@aiqa/ux`, used by two projects:

| Project                          | Where                                                       | Pages                                      | Known findings                        |
| -------------------------------- | ----------------------------------------------------------- | ------------------------------------------ | ------------------------------------- |
| `ux` in `apps/web`               | `pnpm --filter @aiqa/web exec playwright test --project=ux` | every page of the web app, signed in       | none: a finding is fixed in the app   |
| `ux` in the Playwright framework | `pnpm --filter @aiqa/playwright-framework test:ux`          | SauceDemo (login, products, cart), TodoMVC | reviewed, in `tests/ux/ux-known.json` |

## The checks

| Check                      | What it does                                                                               | Fails on                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Responsive                 | the page at 360, 768, 1280 and 1920 px, a full-page screenshot of each                     | sideways scroll, elements drawn over each other, clipped text; at 360 and 768 px, targets under 44 px                      |
| Contrast                   | axe's `color-contrast` rule with `prefers-color-scheme` light, then dark                   | any contrast failure, in either theme                                                                                      |
| Reduced motion             | `prefers-reduced-motion: reduce`                                                           | any animation, any transition over 0.2 s                                                                                   |
| Keyboard                   | Tab from the top until focus leaves the page or comes back                                 | focus that does not show, focus out of document order (and any positive `tabindex`), a loop that leaves elements unreached |
| Escape                     | opens a dialog or menu, presses Escape                                                     | the dialog still open                                                                                                      |
| Reflow (WCAG 1.4.10)       | the page at 320 CSS px wide, the same as 1280 px at 400%                                   | sideways scroll, clipped text                                                                                              |
| 200% zoom                  | 640 px wide, the layout of 1280 px at 200%                                                 | sideways scroll, overlaps, clipped text                                                                                    |
| Text spacing (WCAG 1.4.12) | line height 1.5, letter spacing 0.12em, word spacing 0.16em, paragraph spacing 2em, forced | overlaps, clipped text                                                                                                     |
| Pseudo-locale              | every text node accented and 40% longer: `[Šîĝñ îñ ~ ~]`                                   | overlaps, clipped text, sideways scroll                                                                                    |
| Right to left              | `dir="rtl"` on the page                                                                    | overlaps, clipped text, sideways scroll                                                                                    |
| Budgets                    | layout shift and input delay, measured from the first paint (`observeVitals`)              | CLS over 0.1, INP over 200 ms on the page's interaction                                                                    |

Each check measures in the browser and judges in plain functions (`packages/ux/src/analyse.ts`),
so every rule has unit tests without a browser.

## Findings and the known list

A finding has a stable key, `check:rule:target`, for example
`responsive-360:touch-target:a#item_4_title_link "Sauce Labs Backpack"`. Every test attaches its
findings as `ux-findings` JSON (the UX scorecard reads them). A test fails only on findings not in its
known list. A listed finding still found becomes a `ux-known` annotation; a listed finding gone
becomes `ux-fixed`, a prompt to take it off the list.

The demo sites are not ours to change, so what they get wrong today is listed, each with the reason
it was accepted. The web app is ours, so its list stays empty.

## The UX scorecard

`pnpm report:allure` folds every `ux-findings` attachment into a scorecard: one table per surface
(the web app, the demo sites), one row per area (responsive, themes and motion, keyboard, zoom and
spacing, translation, budgets), each check counted as passed, known or failed. It is written to
`.aiqa/ux-scorecard.json`, shown as the **UX scorecard** result in Allure (an HTML attachment; the
result fails when a finding is new) and as a section of the web app's KPIs page. Lighthouse's best
practices and SEO floors stay in the `lighthouse` project (`tests/audits`).

## Two people at once

`apps/web/tests/e2e/multi-user.spec.ts` (the `multi-user` project) runs a viewer and an admin in two
browser contexts at the same time. A viewer asks the chat to quarantine a test and sends the request
to the admins; an admin, in another session, approves it in the admin area. Four eyes: the viewer
cannot approve, and an admin cannot approve a change they asked for themselves. Two of the three
tests mix the API and the page: the request is made through `/api/chat` and `/api/chat/request`, the
decision in the page, and the result is checked on disk.
