---
name: pattern-extractor
description: Extract the recurring patterns in API, testing and data code into a patterns catalog, with one canonical example each, so generated code copies the house style.
---

# Pattern extractor (API, testing and data code)

Find what the repository does the same way more than once, and write it down once.

## Steps

1. Pick the area's files: api → `src/clients`, `contract.ts`, `api.ts`; testing → specs, fixtures,
   page objects; data → builders, generators, seeds.
2. Group similar constructs (class shape, function signature, error handling, file layout).
3. For each group with two or more members: name it, say when to use it, pick the clearest member as
   canonical, and write a minimal skeleton.
4. Note anti-patterns found once or twice that contradict a pattern (they feed design-review).
5. Write the catalog and `pattern` records.
