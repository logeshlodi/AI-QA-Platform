<!--
The template every learning chapter follows. Copy it, rename it (NN-topic.md), and replace each
placeholder. `pnpm learning:lint` checks every chapter that has a "Chapter-template: v1" line
against this layout, so a heading here must keep its exact wording. `pnpm learning:writing` checks
the writing rules: sentences of 30 words at most, abbreviations written out at first use, and
glossary terms (docs/learning/glossary.md) linked at first use; `--fix` adds the links. Delete these
comments.
-->

# Chapter title

Chapter-template: v1

## About this chapter

- **Read time:** 25 minutes
- **Difficulty:** Beginner | Intermediate | Advanced
- **Prerequisites:** the chapters or skills a reader needs first, with links
- **Learning objectives:** by the end you can …
  - name one thing a reader can do afterwards, as a verb ("write", "explain", "choose")
  - and another

## Concept: the first idea

<!-- One "## Concept:" section per idea. Every heading below is required, in this order. -->

### What it is

One or two sentences a newcomer can follow.

### Why we need it

The problem it solves, and what goes wrong without it.

### Simple explanation

The idea with no jargon. If a term is unavoidable, explain it in the same sentence.

### Analogy

Something from daily life that works the same way, and where the comparison stops working.

### Diagram

```mermaid
flowchart LR
  A[Input] --> B[The idea] --> C[Result]
```

### Real-world example

How a team outside software, or an everyday app, meets the same idea.

### Enterprise and production example

How it looks at scale: many teams, many environments, an audit, an outage.

### In this repository

The file that shows it, with a link and the lines to read: [`path/to/file.ts`](../../path/to/file.ts).

### When to use it and when not to

- Use it when …
- Do not use it when …

### Advantages and disadvantages

| Advantages | Disadvantages |
| ---------- | ------------- |
| …          | …             |

### Common mistakes

1. The mistake, why people make it, and the fix.

### Best practices

- One practice, and why.

### Production recommendations

What to switch on, watch, or forbid before this runs in a pipeline others rely on.

### Told three ways

- **To a junior engineer:** …
- **To a senior engineer:** …
- **In an interview:** the answer in three or four sentences, with one example from this repository.

### Questions

- **Interview:** a question, then the answer in a collapsed block.
- **Coding:** a small task to write, with the file to start from.
- **Scenario:** "the suite is green locally and red in CI…": what do you check first?

## Exercises

1. A short exercise that uses only what this chapter taught.

## Hands-on lab

A task on this repository: the command to run, what to change, and what a correct result looks like.

## Mini project

A piece of work of an hour or two that combines this chapter's concepts.

## Quiz

`pnpm aiqa quiz --topic <topic>`, plus three questions here, answers collapsed.

## Flashcards

| Front | Back |
| ----- | ---- |
| …     | …    |

## Summary

Five lines at most: what to remember.

## Revision

What to re-read in a week, and the one question to answer from memory.

## See also

- Chapters, ADRs and files that this one connects to.
