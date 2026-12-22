# Git and GitHub basics

Chapter-template: v1

## About this chapter

- **Read time:** 30 minutes
- **Difficulty:** Beginner
- **Prerequisites:** [Computer and terminal basics](06-computer-and-terminal.md)
- **Learning objectives:** by the end you can
  - explain what [Git](../glossary.md#git) records, and make a [commit](../glossary.md#commit) on a branch;
  - explain what [GitHub](../glossary.md#github) adds: a shared copy, [pull requests](../glossary.md#pr) and checks;
  - follow this [repository](../glossary.md#repository)'s rules for commit messages and pull requests.

## Concept: Git, commits and branches

### What it is

**Git** is a tool that records the history of a folder of files. Each saved step is a **commit**: a
snapshot of the files with a message saying what changed and why. A **branch** is a line of commits
you can work on without changing anyone else's. The folder with its history is a **repository**.

### Why we need it

Without it, people overwrite each other's work and nobody can say what changed or go back. With it,
every change has an author, a reason and a way to undo it.

### Simple explanation

You change files, choose which changes to save (`git add`), and save them with a message
(`git commit`). Work goes on a branch (`git switch -c fix-login-error`), so `main`, the shared line,
stays working until your change is checked.

| Do this                 | Command                        |
| ----------------------- | ------------------------------ |
| Copy a repository       | `git clone <address>`          |
| See what changed        | `git status`, `git diff`       |
| Start a branch          | `git switch -c my-branch`      |
| Choose changes to save  | `git add <file>`               |
| Save them               | `git commit -m "fix(cart): …"` |
| See history             | `git log --oneline`            |
| Get others' new commits | `git pull`                     |

### Analogy

A notebook where every page is a dated photo of your work, with a note under it. A branch is a copy
of the notebook where you try an idea; if it works, its pages are added to the main notebook.

### Diagram

```mermaid
gitGraph
  commit id: "add login page"
  commit id: "add smoke test"
  branch fix-login-error
  checkout fix-login-error
  commit id: "fix(login): show the lock-out reason"
  checkout main
  merge fix-login-error
  commit id: "next change"
```

### Real-world example

Two testers add tests to the same project in the same week. Each works on a branch; Git combines
their commits, and stops only if both changed the same lines (a **[merge conflict](../glossary.md#merge-conflict)**) for a person to
decide.

### Enterprise and production example

Every change to [production](../glossary.md#production) software goes through Git. A release is a named commit (a **tag**), so a
team can say exactly what code a customer is running, and roll back to the previous tag if needed.

### In this repository

Commit messages follow **[Conventional Commits](../glossary.md#conventional-commits)**: `type(scope): what changed`, in lower case, such as
`fix(edge): the mtls site sends the client certificate headers it sets`. The rule is in
[`commitlint.config.mjs`](../../../commitlint.config.mjs), and the hook in
[`.husky/commit-msg`](../../../.husky/commit-msg) refuses a commit whose message breaks it. The
pre-commit hook formats and lints the files you changed.

### When to use it and when not to

- Use Git for code, tests, documentation and configuration: anything text you will change.
- Do not commit passwords, tokens, large videos or generated reports. `.gitignore` lists files Git
  should leave out.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                 |
| --------------------------------------------- | --------------------------------------------- |
| Full history: who, what, why, and how to undo | Takes practice; error messages can be cryptic |
| Branches let many people work at once         | A secret committed once stays in the history  |

### Common mistakes

1. One giant commit for a week's work. Commit small, related changes with a clear message.
2. Working on `main` directly. Make a branch first.
3. Committing a secret, then deleting it. It is still in the history; the secret must be changed.

### Best practices

- Run `git status` before every commit, and read what you are about to save.
- A commit message says why, not only what ("fix: show the reason a user is locked out").

### Production recommendations

Protect `main` so nothing reaches it without review and passing checks, scan commits for secrets
(this repository runs gitleaks), and tag every release.

### Told three ways

- **To a junior engineer:** branch, change, `git add`, `git commit` with a clear message.
- **To a senior engineer:** small, atomic commits with conventional messages make history readable
  and changelogs automatic; never rewrite shared history.
- **In an interview:** "I work on a branch, commit small changes with Conventional Commit messages,
  and never commit secrets. In this repository commitlint enforces the message format in a hook."

### Questions

- **Interview:** What is a merge conflict?
  <details><summary>Answer</summary>Two branches changed the same lines; Git needs a person to
  choose the result.</details>
- **Coding:** Run `git log --oneline -5`. What types do the last five commits use?
- **Scenario:** You committed a password. What now?
  <details><summary>Answer</summary>Change the password at once; then remove it from the code.
  Deleting it in a new commit does not remove it from history.</details>

## Concept: GitHub and pull requests

### What it is

**GitHub** is a website that keeps a shared copy of a Git repository (the **remote**). A **pull
request** (PR) asks to merge your branch into `main`; teammates review it there, and [automated](../glossary.md#automation)
**checks** ([CI](../glossary.md#ci)) run on it.

### Why we need it

Git on your laptop is only your copy. GitHub is where the team meets: your branch is pushed there,
others read it, the checks prove it works, and only then does it join `main`.

### Simple explanation

`git push` sends your branch to GitHub. You open a PR with a description of what and why. Reviewers
comment, checks run, you fix what they find and push again. When everything is green, the PR is
merged.

### Analogy

Handing in an essay: you submit a draft, a teacher marks it, you correct it, and it goes in the
folder only when it passes. The checks are a spelling and plagiarism checker that runs before the
teacher even reads it.

### Diagram

```mermaid
sequenceDiagram
  participant You
  participant GitHub
  participant CI as Checks (CI)
  participant Reviewer
  You->>GitHub: git push (branch)
  You->>GitHub: open pull request
  GitHub->>CI: run the checks on the branch
  CI-->>GitHub: green or red
  Reviewer->>GitHub: comments or approves
  You->>GitHub: push fixes
  GitHub->>GitHub: merge into main when green
```

### Real-world example

An open-source project receives a PR from a stranger who fixed a typo. The checks pass, a maintainer
approves, and the fix ships in the next release, all without the two ever speaking.

### Enterprise and production example

Branch protection rules on `main` require approved reviews and named checks to pass before merging.
Some teams also need a linked ticket, signed commits, or a code owner's approval for certain folders.

### In this repository

`main` is protected: a PR merges only when the required checks pass (type-check, lint and [unit tests](../glossary.md#unit-test),
CodeQL, the [API](../glossary.md#api) specs, gitleaks and Semgrep). [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)
defines the checks. [Bug reports](../glossary.md#bug-report) and feature requests use the forms in
[`.github/ISSUE_TEMPLATE`](../../../.github/ISSUE_TEMPLATE). [`CONTRIBUTING.md`](../../../CONTRIBUTING.md)
says how to propose a change.

### When to use it and when not to

- Use a PR for every change to a shared repository, even a one-line fix.
- For a throwaway experiment on your laptop, a local branch is enough.

### Advantages and disadvantages

| Advantages                                       | Disadvantages                                   |
| ------------------------------------------------ | ----------------------------------------------- |
| Review and checks before anything reaches `main` | Waiting for review and checks slows small fixes |
| A permanent record of why each change was made   | Large PRs are hard to review well               |

### Common mistakes

1. A PR that does five things. Split it: one change per PR is faster to review and safer to undo.
2. Merging with red checks "because it is only a test". Red means something is wrong.

### Best practices

- The PR description says what changed, why, and what you ran to check it.
- Read your own diff on GitHub before asking anyone else to.

### Production recommendations

Require checks and at least one review on `main`, keep PRs small, and link each PR to its issue or
requirement so the history explains itself.

### Told three ways

- **To a junior engineer:** push your branch, open a PR, fix what the checks and reviewers find, merge
  when green.
- **To a senior engineer:** the PR is the quality gate: required checks, focused diffs, and a
  description that a reader in a year can understand.
- **In an interview:** "Every change goes through a pull request with required checks and review.
  Here, main only accepts a PR when type-checks, lint, unit tests, CodeQL, the API specs and the
  secret and [SAST](../glossary.md#sast) scans are green."

### Questions

- **Interview:** What is branch protection?
  <details><summary>Answer</summary>Rules on a branch, such as required reviews and passing checks,
  before anything can merge into it.</details>
- **Coding:** Open any merged PR in this repository. Which checks ran?
- **Scenario:** Your PR's checks are red on a test you did not touch. What do you do?
  <details><summary>Answer</summary>Read the failure; if it is unrelated and also red on `main`,
  say so on the PR. Do not merge on red.</details>

## Exercises

1. Make a folder, run `git init` in it, add a file and make two commits. Read `git log --oneline`.
2. Write three commit messages in Conventional Commit style for changes you can imagine.

## Hands-on lab

Fork this repository on GitHub, clone your fork and make a branch. Fix a typo in any doc and commit it
with a Conventional Commit message. Push, and open a PR to your own fork. Watch the checks run.

## Mini project

Keep your chapter notes in your own Git repository on GitHub: one commit per chapter, with clear
messages. By the end of Level 0 the history is your learning log.

## Quiz

1. What does `git commit` do? <details><summary>Answer</summary>Saves the chosen changes as a snapshot with a message.</details>
2. What is a pull request? <details><summary>Answer</summary>A request to merge a branch, reviewed and checked first.</details>
3. Format of a commit message here? <details><summary>Answer</summary>`type(scope): what changed`, lower case.</details>

## Flashcards

| Front        | Back                                   |
| ------------ | -------------------------------------- |
| Commit       | A saved snapshot with a message        |
| Branch       | A separate line of commits             |
| Pull request | Ask to merge, with review and checks   |
| Remote       | The shared copy, for example on GitHub |

## Summary

Git records history in commits on branches; GitHub shares it and adds pull requests with review and
checks. Work on a branch, commit small with clear messages, merge only when green, never commit secrets.

## Revision

In a week, make a branch, a commit and a PR from memory, and explain each step aloud.

## See also

- [JavaScript from zero](08-javascript-from-zero.md), next.
- [`CONTRIBUTING.md`](../../../CONTRIBUTING.md); [CI, observability and Kubernetes](../10-ci-and-platform.md).
