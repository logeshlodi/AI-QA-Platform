#!/usr/bin/env node
// Fills in Playwright's side of the healing task in docs/agents-vs-playwright.md (Phase 12, Sprint
// I7), from the score `pnpm aiqa agents compare heal --result <file>` wrote. scripts/healer-comparison.ps1
// runs it at the end; it can also be run by hand:
//
//   node scripts/healer-row.mjs reports/healer-comparison.json [--minutes 6.5] [--doc docs/agents-vs-playwright.md]
//
// It changes one table cell and the line above the table that says the task is still to run, and
// nothing else. The person reads the diff and commits it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The table cell for Playwright's healer, from the score. */
export function healCell(result, minutes) {
  const time = Number.isFinite(minutes) ? `, ${minutes} min` : '';
  if (result.passed) return `PASS: 3 runs in a row, locator replaced, no assertion changed${time}`;
  const why = [];
  if (!result.runsOk) why.push('does not pass 3 runs');
  if (!result.locatorChanged) why.push('broken locator still there');
  if (result.assertionsTouched?.length) why.push(`assertions changed (${result.assertionsTouched.length})`);
  return `FAIL: ${why.join(', ') || 'see the score'}${time}`;
}

/** The document with the Heal row's Playwright cell filled in; throws when the row is not there. */
export function fillHealRow(markdown, cell, day) {
  const lines = markdown.split('\n');
  const at = lines.findIndex((l) => /^\|\s*Heal\s*\|/.test(l));
  if (at < 0) throw new Error('No "| Heal |" row in the results table.');
  const cells = lines[at].split('|');
  // ['', ' Heal ', ' <playwright> ', ' <ours> ', '']
  if (cells.length < 5) throw new Error('The Heal row does not have its two result cells.');
  cells[2] = ` ${cell} `;
  lines[at] = cells.join('|');
  let text = lines.join('\n');
  const note = day ? ` The healing task on Playwright's side ran on ${day}.` : '';
  // The sentence may be wrapped anywhere by the formatter: match it with any whitespace between words.
  const still = /\s+The healing task on Playwright(?:'|’)s side is\s+still to run\./;
  text = still.test(text) ? text.replace(still, note) : text;
  return text;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const option = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const doc = path.resolve(option('--doc') ?? 'docs/agents-vs-playwright.md');
  if (!file) {
    console.error('Usage: node scripts/healer-row.mjs <score.json> [--minutes n] [--doc <file>]');
    process.exitCode = 1;
  } else {
    const result = JSON.parse(readFileSync(path.resolve(file), 'utf8'));
    const minutes = option('--minutes') === undefined ? undefined : Number(option('--minutes'));
    const day = typeof result.at === 'string' ? result.at.slice(0, 10) : undefined;
    writeFileSync(doc, fillHealRow(readFileSync(doc, 'utf8'), healCell(result, minutes), day));
    console.log(`${path.relative(process.cwd(), doc)}: Heal row filled in (${healCell(result, minutes)}).`);
  }
}
