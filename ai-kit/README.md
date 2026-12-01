# ai-kit: the source of the assistants' instructions, prompts, agents, skills and hooks

Everything here is written once and copied, by `pnpm ai-kit:sync`, into the layout each assistant reads:

| Source                           | GitHub Copilot                       | Claude Code                   | Codex and other agents  |
| -------------------------------- | ------------------------------------ | ----------------------------- | ----------------------- |
| `instructions/general.md`        | `.github/copilot-instructions.md`    | `CLAUDE.md` → `AGENTS.md`     | `AGENTS.md`             |
| `instructions/*.instructions.md` | `.github/instructions/` (per path)   | inlined in `AGENTS.md`        | inlined in `AGENTS.md`  |
| `prompts/*.prompt.md`            | `.github/prompts/` (`/name` in chat) | `.claude/commands/` (`/name`) | —                       |
| `agents/*.agent.md`              | `.github/agents/`                    | `.claude/agents/` (subagents) | —                       |
| `skills/<name>/`                 | `.github/skills/<name>/`             | `.claude/skills/<name>/`      | `.codex/skills/<name>/` |
| `hooks/hooks.json`               | `.github/hooks/ai-kit.json`          | `.claude/settings.json`       | —                       |

Edit only this folder, then run `pnpm ai-kit:sync` and commit both. CI runs `pnpm ai-kit:check`, which
fails when a generated file differs from what sync would write, or when a skill card is invalid.

A skill is a folder: `SKILL.md` (what to do, step by step), `skill-card.yaml` (what it needs, gives,
and how to tell it worked; schema in `scripts/ai-kit/card-schema.mjs`), `examples/` (at least one worked
example), and where useful `assets/` (report schemas, templates), `references/` (background to read)
and `scripts/` (helpers it runs).

How to use the kit in each assistant, and how the review gate is run: [docs/ai-kit](../docs/ai-kit/README.md).
