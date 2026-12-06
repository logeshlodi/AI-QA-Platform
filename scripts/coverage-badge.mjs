#!/usr/bin/env node
// Turns Vitest's coverage summary (reports/coverage/coverage-summary.json) into a shields.io endpoint
// file (reports/coverage/badge.json). The docs workflow publishes it with the site at
// /badges/coverage.json, and the README badge reads it from there:
// https://img.shields.io/endpoint?url=https://logeshlodi.github.io/AI-QA-Platform/badges/coverage.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Shields colour for a coverage percentage. */
export function badgeColor(pct) {
  if (pct >= 80) return 'brightgreen';
  if (pct >= 65) return 'green';
  if (pct >= 50) return 'yellow';
  if (pct >= 35) return 'orange';
  return 'red';
}

/** The endpoint JSON for the line coverage in a Vitest/Istanbul json-summary. */
export function coverageBadge(summary) {
  const pct = summary.total.lines.pct;
  return { schemaVersion: 1, label: 'coverage', message: `${pct.toFixed(1)}%`, color: badgeColor(pct) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = path.join(root, 'reports', 'coverage');
  const summary = JSON.parse(fs.readFileSync(path.join(dir, 'coverage-summary.json'), 'utf8'));
  const badge = coverageBadge(summary);
  fs.writeFileSync(path.join(dir, 'badge.json'), `${JSON.stringify(badge)}\n`);
  console.log(`coverage badge: ${badge.message} (${badge.color})`);
}
