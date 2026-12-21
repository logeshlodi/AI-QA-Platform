# LinkedIn post

For you to edit and post with the first blog post. About 200 words; LinkedIn shows the first two
lines before "see more", so the point is in them.

---

I spent the last months building an AI-assisted test platform in the open, with one rule: every AI
step has to prove itself before I trust it.

AI-QA-Platform is a Playwright and TypeScript monorepo that runs in Jenkins, Azure DevOps and GitHub
Actions. On top of the usual suites it has:

• self-healing locators that heal only when one element clearly matches, and turn the fix into a
patch I approve
• agents for triage, flaky tests, test data, accessibility and release notes, each with a
rules-only path and an eval with a pass mark
• retrieval over the repository, where every answer has to cite its source
• a pipeline from a written test case to a reviewed Playwright spec

All of it runs on a local open model on my laptop. No page content leaves the machine.

What surprised me most: retrieval did not make every agent better. I measured it, and now it is on
only where it helped.

Live demo, no sign-in: https://logeshlodi.github.io/AI-QA-Platform/demo/
Code and case study: https://github.com/logeshlodi/AI-QA-Platform

I'm writing up each layer in a short series. First post: [link to post 1]

#QualityEngineering #TestAutomation #Playwright #AIinTesting
