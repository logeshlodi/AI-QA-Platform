# RAG and agents, tested like any other software

Two kinds of AI feature are everywhere now: retrieval (a model that answers from your documents) and
agents (a model in a loop that picks its own next step). Both are in
[AI-QA-Platform](https://github.com/logeshlodi/AI-QA-Platform). Here is how I test them, and one
result I did not expect.

## Retrieval: test the two halves apart

A wrong answer from a RAG feature has two possible causes. Either the right passage was never found,
or it was found and the model misused it. They need different fixes, so they get different tests.

- **Finding** is deterministic, so it gets ordinary assertions. A golden set of 40 questions names
  the files that answer each one, and the eval scores how often one of them is in the top five
  (recall@5). On the laptop, with the embedding model, the hybrid search found one in the top five
  for 39 of the 40 (97.5%). CI runs the same set on keywords alone, with no model, and fails under its
  own bar.
- **Answering** varies, so it gets measured: valid citations, citations of an expected file,
  questions it should decline, and judge scores, compared night to night.

The strongest check is structural. Every claim must cite a numbered source, and code rejects an
answer that cites nothing or cites a source it was not given. "Is it true?" becomes "do the
citations exist, and were they among the sources?", which a test can check.

## The result I did not expect

I assumed retrieval would make every agent better. The rule for the phase was: no agent worse, and
Triage and the Generator better. The first half held. The second did not: Triage and the Generator
gained nothing from retrieval. So retrieval is now on by default only for the Planner and the
Healing review, where it helped. Measuring it saved me from shipping a slower agent that only looked
smarter.

## Agents: put the limits outside the model

A model can be told to stay within a budget and ask before writing. It can also forget. So every
limit that matters lives in code around the model, and each is a plain unit test:

- a tool-call budget, after which the tools are withdrawn and the model must answer;
- approval for every tool that writes, and "no" when nobody is there to ask;
- a schema on the answer, with a fall back to the rules' verdict, never to a guess;
- personal data masked before a prompt reaches a hosted model.

The tests drive the runtime with a scripted model, so a test can make it loop, overrun or answer
badly on purpose and check what the runtime does.

## Check every hand-off

In a run of nine agents, a wrong field at step two surfaces as a strange result at step seven. The
fix is the one we already use for services: a contract at every boundary, checked with a schema, and
a checkpoint after each step, so a stopped run resumes with the same result.

[Guide 14](../learning/14-rag-for-testers.md) covers retrieval and
[guide 15](../learning/15-agentic-ai-for-testers.md) covers agents, each with commands to run.
