import type { z } from 'zod';
import { headingOf, isListItem, itemText, linesOf, paragraphs } from './text';
import type { bugDraftSchema } from './tracker';

/**
 * What every tracker adapter shares about the text it reads and writes: finding a story's acceptance
 * criteria in its description, and the bug report's text, before each adapter turns it into its
 * service's rich text (ADF for Jira, HTML for Azure Boards).
 */

function isCriteriaHeading(line: string): boolean {
  const text = (headingOf(line)?.text ?? line).trim().toLowerCase();
  return text === 'acceptance criteria' || text === 'acceptance criteria:';
}

/** The criteria under an "Acceptance criteria" heading (or a line saying it), one entry each. */
export function acceptanceCriteriaFrom(text: string): string[] {
  const lines = linesOf(text);
  const start = lines.findIndex(isCriteriaHeading);
  if (start < 0) return [];
  const section: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (headingOf(line)) break;
    section.push(line);
  }
  return splitCriteria(section.join('\n'));
}

/**
 * Criteria as written: each list item is one; otherwise each paragraph is one, so a Gherkin scenario
 * (Scenario, Given, When, Then on consecutive lines) stays whole.
 */
export function splitCriteria(text: string): string[] {
  const items: string[] = [];
  for (const lines of paragraphs(text)) {
    if (!isListItem(lines[0]!)) {
      items.push(lines.map((l) => l.trim()).join('\n'));
      continue;
    }
    for (const line of lines) {
      // A line without a marker continues the item above it.
      if (isListItem(line) || !items.length) items.push(itemText(line));
      else items[items.length - 1] += ` ${line.trim()}`;
    }
  }
  return items.filter(Boolean);
}

/** The bug's description as plain text: what the Bug agent found, in the order a developer reads it. */
export function bugText(bug: z.output<typeof bugDraftSchema>): string {
  const steps = bug.stepsToReproduce.map((step, i) => `${i + 1}. ${step}`).join('\n');
  const evidence = bug.attachments.map((a) => a.fileName).join(', ');
  return [
    bug.description.trim(),
    `## Steps to reproduce\n${steps}`,
    `## Expected\n${bug.expected}`,
    `## Actual\n${bug.actual}`,
    `Severity: ${bug.severity}`,
    evidence ? `Evidence attached: ${evidence}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
