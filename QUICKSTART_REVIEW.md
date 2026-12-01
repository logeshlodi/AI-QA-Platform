# Review your work in two minutes

Before you commit:

```sh
pnpm review:uncommitted          # or: scripts/review-uncommitted.sh   /   .\scripts\review-uncommitted.ps1
pnpm review:staged               # only what `git add` staged:  --staged   /   -Staged
```

It writes `review-output/<time>/` (git-ignored) with your changed files, the diff, the rule-based review
of specs and page objects, and `for-assistant.md`. Then either:

- in Claude Code or Copilot chat, type `/review-code`; or
- tell any assistant: "follow review-output/<time>/for-assistant.md".

Fix every **must**. Fix each **should** or write in the code why not (`// review-ok: <reason>`).
**Consider** is up to you. Then run `pnpm lint` and commit.

More: [CODE_REVIEW_GUIDE.md](CODE_REVIEW_GUIDE.md) and [docs/ai-kit](docs/ai-kit/README.md).
