// Unit tests for the AI kit eval: every skill's and prompt's sample answer fits its schema and
// passes its eval.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkKit,
  formatKitEval,
  KIT_ROOT,
  kitEvalPassed,
  kitEvalPrompt,
  loadSkillOutput,
  runKitEvals,
} from '../src/kit-eval';
import { MemoryRunLog } from '../src/log';
import { scriptedModel } from './mock';

const sample = (skill: string) =>
  JSON.parse(
    fs.readFileSync(path.join(KIT_ROOT, 'ai-kit', 'skills', skill, 'examples', 'sample-output.json'), 'utf8'),
  );

// These read and score the whole kit (28 skills, 8 prompts); under a full parallel unit-test run on
// Windows that takes longer than the default 5 s.
describe(
  'kit evals: every skill and prompt against a fixture with planted issues',
  { timeout: 60_000 },
  () => {
    it('the golden answer of every skill and prompt fits its schema and passes its eval (the CI check)', async () => {
      const results = await checkKit();
      expect(results.filter((r) => !r.passed).map((r) => `${r.name}: ${r.problems.join('; ')}`)).toEqual([]);
      expect(results.filter((r) => r.kind === 'skill').length).toBeGreaterThanOrEqual(25);
      expect(results.filter((r) => r.kind === 'prompt').length).toBeGreaterThanOrEqual(8);
      for (const r of results) expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('scores a model answer: everything found passes, a missed planted issue fails with its id', async () => {
      const good = await runKitEvals({
        model: { model: scriptedModel([{ answer: sample('naming-review') }]).model, label: 'mock' },
        log: new MemoryRunLog(),
        only: 'naming-review',
      });
      expect(good).toMatchObject([{ name: 'naming-review', passed: true, problems: [] }]);

      const partial = sample('naming-review');
      partial.findings = partial.findings.slice(0, 2); // drops "flag" and "doStuff"
      const bad = await runKitEvals({
        model: { model: scriptedModel([{ answer: partial }]).model, label: 'mock' },
        log: new MemoryRunLog(),
        only: 'naming-review',
      });
      expect(bad[0]!.passed).toBe(false);
      expect(bad[0]!.score!.missed).toEqual(['flag', 'dostuff']);
      expect(formatKitEval(bad, 'model')).toMatch(
        /FAIL skill naming-review@1\.0\.0: 2\/4 found \(missed flag, dostuff\)/,
      );
    });

    it('a secret repeated in full is a false alarm even when every issue is found', async () => {
      const leaky = sample('diff-hygiene-review');
      leaky.findings[3].message = 'Token ghp_9fK2mQ7xL0pR4sT8vW1yZ3aB5cD7eF9gH1jK in the code';
      const [r] = await runKitEvals({
        model: { model: scriptedModel([{ answer: leaky }]).model, label: 'mock' },
        log: new MemoryRunLog(),
        only: 'diff-hygiene-review',
      });
      expect(r!.score!.falseAlarms).toEqual(['no-full-secret']);
      expect(r!.passed).toBe(false);
    });

    it('a prompt is answered in Markdown and scored on the text; no model gives a reason, not a crash', async () => {
      const answer = fs.readFileSync(
        path.join(KIT_ROOT, 'ai-kit', 'prompts', 'evals', 'review-code', 'sample-output.md'),
        'utf8',
      );
      const [ok] = await runKitEvals({
        model: { model: scriptedModel([{ answer: { answer } }]).model, label: 'mock' },
        log: new MemoryRunLog(),
        only: 'review-code',
      });
      expect(ok).toMatchObject({ kind: 'prompt', passed: true });
      const [off] = await runKitEvals({ model: { model: undefined, label: 'off' }, only: 'review-code' });
      expect(off).toMatchObject({ passed: false, reason: 'no model configured' });
    });

    it('tells the model the skill text, the schema and the fixture', async () => {
      const e = (await loadSkillOutput()).listKitEvals(KIT_ROOT).find((x) => x.name === 'locator-healing')!;
      const { system, prompt } = kitEvalPrompt(e);
      expect(system).toContain('locator-healing');
      expect(system).toContain('"specsRun"');
      expect(prompt).toContain('Go to checkout');
      // The rule names the eval looks for live in references/; the model must see them.
      const review = (await loadSkillOutput())
        .listKitEvals(KIT_ROOT)
        .find((x) => x.name === 'playwright-spec-review')!;
      expect(kitEvalPrompt(review).system).toContain('--- references/rules.md ---');
      expect(kitEvalPrompt(review).system).toContain('no-fixed-wait');
    });

    it('a model run fails the build only below the share of evals it must pass', () => {
      const r = (passed: boolean) => ({
        kind: 'skill' as const,
        name: 'x',
        version: '1.0.0',
        problems: [],
        passed,
      });
      const run = [r(true), r(true), r(false), r(false), r(false)]; // 40 %
      expect(kitEvalPassed(run)).toBe(false);
      expect(kitEvalPassed(run, 40)).toBe(true);
      expect(kitEvalPassed(run, 41)).toBe(false);
      expect(kitEvalPassed([], 0)).toBe(false);
    });
  },
);
