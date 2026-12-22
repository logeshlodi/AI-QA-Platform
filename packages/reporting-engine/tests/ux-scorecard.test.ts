// Unit tests for the UX scorecard built from the ux projects' Allure results.
import { describe, expect, it } from 'vitest';
import type { AllureResult } from '../src/allure';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readUxScorecard, uxScorecard, uxScorecardHtml, writeUxScorecard } from '../src/ux-scorecard';

const result = (suite: string, source: string): AllureResult => ({
  uuid: source,
  name: source,
  status: 'passed',
  labels: [{ name: 'parentSuite', value: suite }],
  attachments: [{ name: 'ux-findings', source }],
});

const finding = (check: string, rule = 'touch-target', target = 'a') => ({
  check,
  rule,
  target,
  detail: 'd',
  key: `${check}:${rule}:${target}`,
});

const files: Record<string, string> = {
  web: JSON.stringify({
    ran: ['responsive-360', 'responsive-1280', 'keyboard'],
    findings: [],
    new: [],
    known: [],
  }),
  demo: JSON.stringify({
    ran: ['responsive-360', 'responsive-1280', 'keyboard'],
    findings: [finding('responsive-360'), finding('keyboard', 'visible-focus', 'button')],
    new: ['keyboard:visible-focus:button'],
    known: ['responsive-360:touch-target:a'],
  }),
};

describe('UX scorecard', () => {
  const card = uxScorecard(
    [result('Web app', 'web'), result('UI', 'demo'), { uuid: 'x', name: 'not ux', status: 'passed' }],
    (s) => files[s],
    new Date('2026-12-07T05:00:00Z'),
  );

  it('scores each surface by area: passed, known or failed per check run', () => {
    expect(card.surfaces.map((s) => [s.surface, s.score])).toEqual([
      ['UI', 33],
      ['Web app', 100],
    ]);
    const demo = card.surfaces[0]!;
    expect(demo.areas).toEqual([
      { area: 'Responsive', checks: 2, passed: 1, known: 1, failed: 0 },
      { area: 'Keyboard', checks: 1, passed: 0, known: 0, failed: 1 },
    ]);
    expect(demo.newFindings).toEqual(['visible-focus button: d']);
    expect(card.score).toBe(67); // 4 of 6 checks passed outright
  });

  it('renders as an HTML page with a table per surface', () => {
    const html = uxScorecardHtml(card);
    expect(html).toContain('<h1>UX scorecard: 67%</h1>');
    expect(html).toContain('<caption>UI, UX checks by area</caption>');
    expect(html).toContain('<li>visible-focus button: d</li>');
  });

  it('is empty when no ux test ran', () => {
    expect(uxScorecard([], () => undefined).surfaces).toEqual([]);
  });

  it('is written from a folder of results and read back; nothing is written when no ux test ran', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-ux-'));
    fs.writeFileSync(path.join(dir, 'web'), files.web!);
    const file = path.join(dir, 'out', 'ux-scorecard.json');
    expect(writeUxScorecard(dir, [result('Web app', 'web'), result('Web app', 'missing')], file)?.score).toBe(
      100,
    );
    expect(readUxScorecard(file)?.surfaces[0]?.surface).toBe('Web app');
    expect(writeUxScorecard(dir, [], path.join(dir, 'none.json'))).toBeUndefined();
    expect(readUxScorecard(path.join(dir, 'none.json'))).toBeUndefined();
  });

  it('names an unknown check "Other" and a result with no suite "UX"', () => {
    const card = uxScorecard(
      [{ uuid: 'u', name: 'u', status: 'passed', attachments: [{ name: 'ux-findings', source: 's' }] }],
      () => JSON.stringify({ ran: ['brand-new-check'], findings: [], new: [], known: [] }),
    );
    expect(card.surfaces[0]).toMatchObject({ surface: 'UX', areas: [] });
  });

  it('reads findings that allure-playwright filed under a step, as it does for testInfo.attach', () => {
    const nested: AllureResult = {
      uuid: 'n',
      name: 'n',
      status: 'passed',
      labels: [{ name: 'parentSuite', value: 'Web app' }],
      steps: [{ steps: [{ attachments: [{ name: 'ux-findings', source: 'web' }] }] }],
    };
    const fromSteps = uxScorecard([nested], (s) => files[s]);
    expect(fromSteps.surfaces.map((s) => s.surface)).toEqual(['Web app']);
    expect(fromSteps.score).toBe(100);
  });
});
