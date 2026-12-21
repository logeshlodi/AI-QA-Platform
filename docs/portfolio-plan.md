# Phase 13 plan: portfolio and proof

Date: 21 Dec 2026. Status: in progress. P0 (this plan) is on `main` (182). P1's samples are written by
`pnpm samples` and checked by `pnpm samples:check`.

Phases 1 to 12 built the platform. Phase 13 makes it easy to see and to check: a live demo anyone can
open without signing in, sample outputs, a demo GIF and video, an architecture PDF, a case study with
real numbers, and the v4.0.0 release. It adds no new test capability; everything it shows already
runs.

## Where this phase comes from

The enhancement roadmap (30 Nov 2026) has 13 phases plus a learning track and a definition of done.
Phase 13, "Portfolio and proof" (3 to 4 days, v4.0), is the last numbered phase. Its items, each
checked against `main` on 21 Dec:

| Roadmap item                                                                       | On `main` today                                               | Sprint |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------ |
| Demo GIF refreshed: failure, triage, heal, patch and dashboard in 60 s             | `docs/assets/demo.gif` from `scripts/demo-frames.mjs`, older  | P1     |
| Sample outputs in `docs/samples/`, sanitised                                       | No `docs/samples/`                                            | P1     |
| Live demo: the web app on GitHub Pages with recorded data, no sign-in              | The web app needs Keycloak and a server                       | P2     |
| Architecture PDF exported from the docs                                            | Seven architecture pages; Mermaid is not rendered on the site | P3     |
| Enterprise case study: problem, approach, numbers from the benchmarks              | KPI benchmark figures exist (Phase 12, I7); no case study     | P3     |
| Blog series (5 posts) and a LinkedIn post, drafted for you to publish              | None                                                          | P4     |
| Resume section and interview guide with this platform's talking points             | Quiz bank of 131 questions; no portfolio topic                | P4     |
| Demo video, 5 to 10 min, from the demo scenarios; you record or narrate            | `docs/demo-scenarios.md` has the five scenarios               | P4, P5 |
| v4.0.0 released; video, live demo and case study linked from the README (the gate) | Only `v1.0.0` is tagged; 82 changesets wait                   | P5     |

The README's roadmap table stopped at hardening and v1.0.0; P0 brings it up to date.

## What is left after this phase

- **The learning track** (the roadmap gives it 20 to 25 days): 20 chapters on one template with a
  lint, a guide to every folder, file and package, 500 or more interview questions, PDF books, and a
  beginner path. On `main` today: 16 guides, the 18-stop learning path, 8 labs and 131 questions.
  This plan proposes it as Phase 14 (open question 3).
- **The definition of done:** every phase gate met, `docs/maintenance.md`, and every pipeline green
  seven nights running on the final commit.

## Rules this phase keeps

- **One phase at a time, nothing breaks.** Each piece is one pull request based on `main`, merged by
  you, green in GitHub Actions before the next piece that depends on it.
- **The previous phases close first.** Phase 11 closes on the agents nightly of 21 Dec; Phase 12 on
  its laptop gates. P0 to P4 add documents, a demo build and scripts beside them and change nothing
  those runs measure. P5 (the release) waits until both are closed.
- **Nothing private is published.** Samples, the live demo's data and the case study come from
  recorded fixtures and the demo apps (SauceDemo, Restful-Booker, our order service). A CI check
  fails a sample that holds a token, a private host, an e-mail address or a path from the laptop.
- **You publish.** Blog posts, the LinkedIn post and the video are drafted here; posting them is
  yours. The `v4.0.0` tag makes a public release, so it is pushed only on your word.
- **Open source only.** The one new package is `mermaid` (MIT), to draw the diagrams on the docs site
  and in the PDF. It is named in its pull request and checked by `pnpm security:licences`.

## Sprints

About 5 to 7 working days. The roadmap's 3 to 4 grows with the live demo, which needs a build of
the web app that runs without a server.

### P0. The plan (half a day)

- This document, and a "planned" section for Phase 13 in `STATUS.md`.
- The README's roadmap table brought up to date: the roadmap's Phases 6 to 12, Phase 13 planned,
  and the learning track.

### P1. Samples and the demo GIF (1 day)

- `docs/samples/`: one sanitised example of each output, written by `pnpm samples`
  (`scripts/samples/make.ts`) from the web app's fixed fixture set and rules-only commands: the run
  history, flaky tests, the triage rules' failure analysis, the heal decisions, the KPI figures, test
  data from a fixed seed, an `aiqa automate` read-back, and an orchestrated run's requirement, plan,
  report, release note, bug report and step log. A README says what each one is and which command
  made it. CI writes them again and fails if anything changes. The dashboard screenshot, a trace and
  the HTML and Allure report summaries need a browser, so they come with the GIF's workflow below.
- `scripts/check-samples.mjs` (`pnpm samples:check`), run in CI: fails on anything that looks like a
  token, a private host, a private e-mail address or a laptop path, and on a sample the README does
  not list.
- The demo GIF made again in 60 s or less: a failing run, triage, the heal, its patch and the
  dashboard. `demo-frames.mjs` gains those steps; a workflow you start by hand builds the GIF as an
  artifact, and the GIF is committed from it.

Gate: every sample passes the check, and the GIF is under 60 s.

### P2. The live demo (2 days)

- `pnpm --filter @aiqa/web demo:build` (`apps/web/scripts/live-demo.ts`): builds the web app under the
  demo's path, starts it on the fixed fixture set with a session made for that run alone, visits
  every page reachable from the overview as a read-only viewer, and saves the HTML each one rendered.
  Scripts are taken out (every page is rendered on the server, so its tables and charts are in the
  HTML), a banner says it is a read-only demo, forms are inert, and links to anything that needs the
  server (sign-in, admin, downloads) go to a "not in the demo" page. The app itself is unchanged but
  for `basePath` read from `NEXT_BASE_PATH`.
- `docs.yml` builds it into the docs site at `/demo/`, and CI's docs job does the same on every pull
  request. The build fails if a page keeps a script or lacks its banner, and the docs site's link
  check then runs over the demo's pages too.
- The README and the docs site's home page link to it.

Gate: the public `/demo/` link opens every page with no sign-in.

### P3. Proof documents (1 to 2 days)

- Mermaid diagrams drawn on the docs site (today they show as code).
- `pnpm docs:pdf`: the architecture pages printed to one PDF by Playwright, diagrams drawn, built in
  CI and attached to each release. A baseline test checks its page count and headings with
  `@aiqa/doc-compare`.
- `docs/case-study.md`: the problem, the approach and the numbers. `pnpm case-study`
  (`scripts/case-study/figures.ts`) writes the figures: the platform's size counted from git, the
  Triage rules run on their labelled failures with no model, and the laptop's measured runs from
  `scripts/case-study/measured.json`, each row citing the `STATUS.md` section that writes the run up.
  Runs only the laptop can make (healer comparison, fast judge, automate 15 of 20, the KPI
  benchmarks) are listed as "to be measured" until they are written up. The docs workflows refresh
  the figures before every build.

Gate: the PDF builds in CI, and every figure in the case study names its source.

### P4. In your voice (1 day)

- Five blog posts and one LinkedIn post in `docs/portfolio/`, drafted for you to edit and publish:
  the platform in one page, self-healing with a review step, testing AI features, RAG and agents for
  testers, and test case to automation.
- `docs/portfolio/resume.md`: a resume section and STAR stories from this repository.
- A `portfolio` quiz topic with the questions an interviewer asks about it, and guide 17 ("Showing
  your work") on the learning path.
- `docs/portfolio/video-script.md`: a 5 to 10 minute script and shot list from the five demo
  scenarios, with the commands to run on screen.

Gate: the posts and the script pass the docs site's link check.

### P5. Release and close (1 day)

- The pending changesets versioned to `4.0.0`, with `CHANGELOG.md` grouped by the roadmap's releases
  (v1.1, v2.0, v3.0, v4.0) under the one tag (open question 1).
- On your word, the `v4.0.0` tag: the release workflow publishes the notes, the SBOM, the signed
  images on GHCR and the architecture PDF.
- The README links the video (once you have uploaded it), the live demo and the case study.
- Phase 13 closed in `STATUS.md`.

Gate (the roadmap's): **v4.0.0 released; the video, the live demo and the case study linked from the
README**, with every pipeline green on the closing commit.

## Pull requests

About 14, each based on `main`.

| Sprint | Pull requests                                                                             |
| ------ | ----------------------------------------------------------------------------------------- |
| P0     | 1. This plan, the STATUS section and the README roadmap table                             |
| P1     | 2. `docs/samples/` and its check · 3. the demo GIF and its workflow                       |
| P2     | 4. the web app's demo build · 5. published at `/demo/` with its spec                      |
| P3     | 6. Mermaid on the docs site · 7. the architecture PDF · 8. the case study and its figures |
| P4     | 9. blog and LinkedIn drafts · 10. resume, quiz topic and guide 17 · 11. the video script  |
| P5     | 12. version 4.0.0 and the changelog · 13. README links · 14. Phase 13 closed in STATUS    |

## What you do

| When | What                                                                                         |
| ---- | -------------------------------------------------------------------------------------------- |
| Now  | Send the 21 Dec agents nightly result, so Phase 11 can close                                 |
| P3   | The Phase 11 and 12 model runs, whose numbers fill the case study                            |
| P4   | Edit and publish the blog and LinkedIn posts                                                 |
| P5   | Record and narrate the video, upload it to YouTube, send the link; say yes to the v4.0.0 tag |

Nothing here costs money.

## Open questions for you

Each has the answer this plan assumes; tell me if you would rather go another way.

1. **Releases.** The roadmap names v1.1, v2.0 and v3.0 before v4.0. Tagging them now would point all
   three at today's code, so this plan goes straight to `v4.0.0`, with the changelog grouped by
   roadmap release.
2. **Where the live demo lives.** At `/demo/` on the docs site's GitHub Pages, since a repository has
   one Pages site.
3. **The learning track.** Planned as Phase 14 after this one, since it is 20 to 25 days of work.
