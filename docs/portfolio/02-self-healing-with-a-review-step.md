# Self-healing tests that cannot hide a bug

A self-healing locator sounds like free maintenance: the button's id changed, the test finds the
button another way and passes. The problem is the other case. If the button was removed on purpose,
a healed test passes over a real regression and nobody hears about it. So the healer in
[AI-QA-Platform](https://github.com/logeshlodi/AI-QA-Platform) is built around one decision: healing
never rewrites source code on its own
([ADR 0003](../adr/0003-healing-never-rewrites-source.md)).

## How it decides

While a locator works, the healer keeps a fingerprint of the element: test id, role, accessible
name, text, attributes and its place in the page. When the locator later finds nothing, four rule
strategies propose candidates, and each is scored against the fingerprint.

- **One clear match**, above the threshold (0.75 by default) and ahead of the runner-up by a margin,
  is a heal.
- **Several close candidates** are ambiguous, so the healer refuses. A local model can break the tie
  if AI is switched on, and its pick still has to pass the same check.
- **Nothing good enough** is a refusal.

Every outcome, heals and refusals alike, goes into an audit trail with the score and the runner-up.

## Three modes, one safe default

| Mode      | What happens                                                                  |
| --------- | ----------------------------------------------------------------------------- |
| `off`     | Plain Playwright                                                              |
| `suggest` | The test still fails, and the report names the locator that would have worked |
| `runtime` | The healed locator is used for this run only, and logged                      |

`suggest` is the default. A red test with a suggested fix is better than a green test with a silent
one.

## The review step

`aiqa agents heal-review` reads the audit trail and turns a heal into a one-line page-object patch,
in a pull request or a yes or no prompt. A person reads the diff and decides. A declined fix is not
offered again. The patch changes the page object, never the spec, so one fix covers every test that
uses that element.

## What I would tell a team

- Score candidates against what the element was, not against what the test hoped for.
- Refuse more than you heal at first. A refusal costs a minute; a wrong heal costs trust.
- Keep the audit trail. It is also your report of how often the UI changes under the tests.

[Guide 5](../learning/05-self-healing-and-ai.md) walks through the code, and
[demo scenario 2](../demo-scenarios.md) shows a heal from break to approved patch in three minutes.
