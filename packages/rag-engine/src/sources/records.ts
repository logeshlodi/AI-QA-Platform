// Record sources: knowledge that is not a file in the repository but one record at a time.
//
// - The interview bank: one document per question, with its outline and the files behind it.
// - Past failures from the run history: one document per distinct failure, so Triage can find "a
//   failure like this one" by meaning, not only by exact signature. Error text quotes demo sites'
//   pages, so these documents are untrusted.
// - Decisions people made on agent output (decisions.jsonl): triage labels and approved or declined
//   heals. A person's note is free text, so these are untrusted too.
//
// Each reader takes its data as an argument where it can, so tests pass plain objects; the default
// readers open the real stores read-only and never create anything.
import fs from 'node:fs';
import { z } from 'zod';
import { QUESTIONS, type Question } from '@aiqa/interview-learning';
import { HISTORY_DIR, openRunHistory, type StoredRun } from '@aiqa/reporting-engine';
import { contentHash } from '../hash';
import type { SourceDocument } from '../types';

/** One document per interview question. */
export function interviewDocuments(questions: readonly Question[] = QUESTIONS): SourceDocument[] {
  return questions.map((q) => ({
    path: `interview:${q.id}`,
    source: 'interview',
    kind: 'record',
    trust: 'trusted',
    text: [
      `Interview question (${q.topic}, ${q.level}): ${q.question}`,
      ...q.outline.map((point) => `- ${point}`),
      `Files: ${q.files.join(', ')}`,
    ].join('\n'),
  }));
}

/** The first line of an error, without ANSI colour codes: enough to tell failures apart. */
export function firstErrorLine(message: string): string {
  // Removes terminal colour codes (ESC [ … m).
  const plain = message.replace(/\u001b\[[0-9;]*m/g, '');
  return (plain.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, 300);
}

/**
 * One document per distinct failure (same test, same first error line) in the given runs, newest
 * first. A failure that repeats across runs is one document that says how often it was seen.
 */
export function runFailureDocuments(runs: readonly StoredRun[], maxErrorChars = 1200): SourceDocument[] {
  const seen = new Map<string, { doc: SourceDocument; count: number; lastAt: string }>();
  for (const { run, results } of [...runs].sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))) {
    for (const r of results) {
      if ((r.status !== 'failed' && r.status !== 'timedOut') || !r.errorMessage) continue;
      const key = `${r.testId}\u0000${firstErrorLine(r.errorMessage)}`;
      const existing = seen.get(key);
      if (existing) {
        existing.count++;
        continue;
      }
      seen.set(key, {
        count: 1,
        lastAt: run.startedAt,
        doc: {
          path: `run-history:${r.file}:${contentHash(key)}`,
          source: 'run-history',
          kind: 'record',
          trust: 'untrusted',
          text: [
            `Past failure in suite ${run.suite}${r.project ? ` (${r.project})` : ''}: ${r.title}`,
            `File: ${r.file}`,
            r.failureCategory ? `Category: ${r.failureCategory}` : '',
            `Error:\n${r.errorMessage.slice(0, maxErrorChars)}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      });
    }
  }
  return [...seen.values()].map(({ doc, count, lastAt }) => ({
    ...doc,
    date: lastAt.slice(0, 10),
    text: `${doc.text}\nSeen ${count} time${count === 1 ? '' : 's'}, last on ${lastAt.slice(0, 10)}.`,
  }));
}

/** Reads recent runs from the run history, read-only. No history reads as no documents. */
export function readRunFailureDocuments(dir = HISTORY_DIR, limit = 200): SourceDocument[] {
  const repo = openRunHistory(dir);
  try {
    return runFailureDocuments(repo.listRuns(limit));
  } finally {
    repo.close();
  }
}

// The two decision shapes written by @aiqa/ai-agents (memory.ts). Kept loose here, and read without
// importing that package, because the agents will import this one (R3): the dependency goes one way.
const decisionLine = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('triage'),
    at: z.string(),
    testId: z.string(),
    title: z.string(),
    signature: z.string(),
    label: z.string(),
    agentLabel: z.string().optional(),
    note: z.string().optional(),
  }),
  z.object({
    kind: z.literal('heal'),
    at: z.string(),
    locatorKey: z.string(),
    failedSelector: z.string(),
    suggestion: z.string(),
    verdict: z.string(),
    note: z.string().optional(),
  }),
]);

/** One document per decision line. Lines that are not valid decisions are skipped, not trusted. */
export function decisionDocuments(jsonl: string): SourceDocument[] {
  const docs: SourceDocument[] = [];
  jsonl.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return; // A broken line is the writer's problem; it is simply not indexed.
    }
    const result = decisionLine.safeParse(parsed);
    if (!result.success) return;
    const d = result.data;
    const text =
      d.kind === 'triage'
        ? [
            `Triage decision on ${d.at.slice(0, 10)}: "${d.title}" labelled ${d.label}` +
              (d.agentLabel && d.agentLabel !== d.label ? ` (the agent had said ${d.agentLabel})` : ''),
            `Error signature: ${d.signature}`,
            d.note ? `Note: ${d.note}` : '',
          ]
        : [
            `Heal decision on ${d.at.slice(0, 10)}: ${d.verdict} for locator ${d.locatorKey}`,
            `Failed selector: ${d.failedSelector}`,
            `Suggested: ${d.suggestion}`,
            d.note ? `Note: ${d.note}` : '',
          ];
    docs.push({
      path: `decision:${d.kind}:${index + 1}`,
      source: 'decisions',
      kind: 'record',
      trust: 'untrusted',
      ...(/^\d{4}-\d{2}-\d{2}/.test(d.at) ? { date: d.at.slice(0, 10) } : {}),
      text: text.filter(Boolean).join('\n'),
    });
  });
  return docs;
}

/** Reads decisions.jsonl if it exists. */
export function readDecisionDocuments(file: string): SourceDocument[] {
  if (!fs.existsSync(file)) return [];
  return decisionDocuments(fs.readFileSync(file, 'utf8'));
}
