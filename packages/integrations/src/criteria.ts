import type { z } from 'zod';
import type { bugDraftSchema } from './tracker';

/**
 * What every tracker adapter shares about the text it reads and writes: finding a story's acceptance
 * criteria in its description, and the bug report's text, before each adapter turns it into its
 * service's rich text (ADF for Jira, HTML for Azure Boards).
 */

/** The criteria under an "Acceptance criteria" heading (or a line saying it), one entry each. */
export function acceptanceCriteriaFrom(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^\s*(?:#{1,6}\s*)?acceptance criteria\s*:?\s*$/i.test(l));
  if (start < 0) return [];
  const section: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    section.push(line);
  }
  return splitCriteria(section.join('\n'));
}

const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+/;

/**
 * Criteria as written: each list item is one; otherwise each paragraph is one, so a Gherkin scenario
 * (Scenario, Given, When, Then on consecutive lines) stays whole.
 */
export function splitCriteria(text: string): string[] {
  const items: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    const lines = paragraph.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    if (LIST_ITEM.test(lines[0]!)) {
      for (const line of lines) {
        if (LIST_ITEM.test(line) || !items.length) items.push(line.replace(LIST_ITEM, '').trim());
        else items[items.length - 1] += ` ${line.trim()}`;
      }
    } else items.push(lines.map((l) => l.trim()).join('\n'));
  }
  return items.filter(Boolean);
}

/** The bug's description as plain text: what the Bug agent found, in the order a developer reads it. */
export function bugText(bug: z.output<typeof bugDraftSchema>): string {
  return [
    bug.description.trim(),
    `## Steps to reproduce\n${bug.stepsToReproduce.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    `## Expected\n${bug.expected}`,
    `## Actual\n${bug.actual}`,
    `Severity: ${bug.severity}`,
    bug.attachments.length ? `Evidence attached: ${bug.attachments.map((a) => a.fileName).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
