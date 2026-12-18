// The release gates of an orchestrated run (Phase 11, Sprint A3), decided by rules from what every
// step found. Each gate says pass, fail or open; a gate that is not passed says why and, when a
// person can close it, who. The release agent turns them into the go or no-go note, and the rules
// make the decision whether or not a model words it, so a model cannot talk a failed gate into a go.
import { checkHandoff, type GatesRelease } from '../handoffs';
import type { StepOutput } from './steps';

export interface GateFacts {
  requirement: StepOutput<'requirement'>;
  plan: StepOutput<'plan'>;
  generate: StepOutput<'generate'>;
  execute: StepOutput<'execute'>;
  triage: StepOutput<'triage'>;
  bug: StepOutput<'bug'>;
  heal: StepOutput<'heal'>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

type Gate = GatesRelease['gates'][number];

/** The six gates, in the order a reader checks them: story, plan, specs, tests, bugs, heals. */
export function orchestrationGates(f: GateFacts): Gate[] {
  const questions = f.requirement.conditions.questions.length;
  const story: Gate = questions
    ? {
        name: 'Story is clear',
        status: 'open',
        detail: `${plural(questions, 'question')} for the story's author: see requirement.md`,
        owner: 'product owner',
      }
    : { name: 'Story is clear', status: 'pass' };

  const uncovered = f.plan.plan.uncovered.map((u) => u.conditionId);
  const planned: Gate = f.plan.empty
    ? {
        name: 'Every condition has a test planned',
        status: 'fail',
        detail: 'no condition names an outcome a test can check',
        owner: 'product owner',
      }
    : uncovered.length
      ? {
          name: 'Every condition has a test planned',
          status: 'open',
          detail: clip(`not planned yet: ${uncovered.join(', ')}`, 300),
          owner: 'QA',
        }
      : { name: 'Every condition has a test planned', status: 'pass' };

  // Specs count when the story has some to run: written now, named on the command line, or found.
  const specs: Gate = f.execute.specs.length
    ? f.generate.rejected.length
      ? {
          name: 'Specs written for the story',
          status: 'open',
          detail: clip(
            `${plural(f.generate.rejected.length, 'generated spec')} did not pass review: ${f.generate.rejected.map((r) => r.scenario).join(', ')}`,
            300,
          ),
          owner: 'QA',
        }
      : { name: 'Specs written for the story', status: 'pass' }
    : {
        name: 'Specs written for the story',
        status: 'open',
        detail: clip(
          `no spec tests this story yet${f.generate.reason ? ` (${f.generate.reason})` : ''}`,
          300,
        ),
        owner: 'QA',
      };

  const t = f.execute.totals;
  const tests: Gate = !f.execute.ran
    ? {
        name: 'Tests pass',
        status: 'open',
        detail: clip(`nothing ran: ${f.execute.reason ?? 'no specs'}`, 300),
        owner: 'QA',
      }
    : t.failed
      ? {
          name: 'Tests pass',
          status: 'fail',
          detail: `${t.failed} of ${plural(t.total, 'test')} failed`,
        }
      : {
          name: 'Tests pass',
          status: 'pass',
          detail: `${t.passed + t.flaky} of ${plural(t.total, 'test')} passed`,
        };

  const bugName = (b: { title: string; issue?: { key: string } }) =>
    b.issue ? `${b.title} (${b.issue.key})` : b.title;
  const bugs: Gate = f.bug.reports.length
    ? {
        name: 'No product bugs',
        status: 'fail',
        detail: clip(
          `${plural(f.bug.reports.length, 'bug')} found: ${f.bug.reports.map(bugName).join('; ')}`,
          300,
        ),
        owner: 'developers',
      }
    : { name: 'No product bugs', status: 'pass' };

  // A failure nobody could judge is not a pass: someone has to look before the release.
  const undecided = f.triage.verdicts.filter((v) => !v.next).length;
  const heals: Gate = f.heal.proposals.length
    ? {
        name: 'Heals and undecided failures reviewed',
        status: 'open',
        detail: `${plural(f.heal.proposals.length, 'locator fix', 'locator fixes')} to review: run aiqa agents heal-review`,
        owner: 'QA',
      }
    : undecided
      ? {
          name: 'Heals and undecided failures reviewed',
          status: 'open',
          detail: `${plural(undecided, 'failure')} Triage could not decide`,
          owner: 'QA',
        }
      : { name: 'Heals and undecided failures reviewed', status: 'pass' };

  return [story, planned, specs, tests, bugs, heals];
}

/** The gates → release hand-off for one story's run. */
export function gatesForRelease(release: string, f: GateFacts): GatesRelease {
  return checkHandoff('gates-release', { release: clip(release, 80), gates: orchestrationGates(f) });
}
