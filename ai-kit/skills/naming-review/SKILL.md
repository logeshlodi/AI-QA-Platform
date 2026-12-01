---
name: naming-review
description: Review new or renamed identifiers, files and test titles for names that say what a thing is or does in the domain, consistently with the rest of the repository.
---

# Naming review

Good names let a beginner read the code without asking. Review only names the diff introduces.

## Checks

1. **Domain words**: a name uses the word the product and the docs use (search `docs/` and
   `memories/repo/domain/glossary.jsonl`). One idea, one word: not `order` here and `purchase` there.
2. **Intent over mechanics**: `addToCart(item)` not `clickButton()`; `lockedOutUser` not `user3`.
3. **Kind matches**: functions are verbs, booleans read as questions (`isLoaded`, `hasErrors`),
   collections are plural, files are kebab-case with the kind suffix (`cart.page.ts`, `booking.client.ts`).
4. **Test titles** say what the user gets.
5. **No abbreviations** a newcomer cannot expand, except the domain's own (API, URL, ISO8583).

Write each finding as `file:line — <name> breaks "naming-<check>": <consequence>. Rename to <suggestion>.`
