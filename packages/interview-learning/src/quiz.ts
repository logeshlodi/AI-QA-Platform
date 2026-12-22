// Quiz helpers: picks questions by seed, level, topic and kind, schedules reviews in Leitner boxes,
// and formats questions, answers, coverage and scores.
import { ALL_QUESTIONS } from './bank';
import { KINDS, LEVELS, TOPICS, type Kind, type Level, type Question, type Topic } from './types';

export interface PickOptions {
  topic?: Topic;
  level?: Level;
  kind?: Kind;
  count?: number;
  /** Same seed, same questions in the same order. */
  seed?: number;
}

/** A small seeded generator (mulberry32), so a quiz can be repeated exactly. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Questions matching the filters, shuffled by the seed, at most `count` of them. */
export function pickQuestions(
  options: PickOptions = {},
  bank: readonly Question[] = ALL_QUESTIONS,
): Question[] {
  const matching = bank.filter(
    (q) =>
      (!options.topic || q.topic === options.topic) &&
      (!options.level || q.level === options.level) &&
      (!options.kind || q.kind === options.kind),
  );
  const next = random(options.seed ?? Date.now());
  const shuffled = [...matching];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled.slice(0, options.count ?? shuffled.length);
}

/** How many questions each topic has, by level. */
export function coverage(bank: readonly Question[] = ALL_QUESTIONS): Record<Topic, Record<Level, number>> {
  const table = Object.fromEntries(
    TOPICS.map((t) => [t, Object.fromEntries(LEVELS.map((l) => [l, 0]))]),
  ) as Record<Topic, Record<Level, number>>;
  for (const q of bank) table[q.topic][q.level]++;
  return table;
}

export function formatQuestion(q: Question, index: number, total: number): string {
  return `[${index}/${total}] ${q.topic} · ${q.level} · ${q.kind}\n\n  ${q.question}\n`;
}

export function formatAnswer(q: Question): string {
  const lines = [
    '  A strong answer covers:',
    ...q.outline.map((p) => `   - ${p}`),
    '',
    '  See it in the code:',
  ];
  lines.push(...q.files.map((f) => `   ${f}`));
  if (q.lab) lines.push('', `  Practise it: pnpm lab ${q.lab.slice(0, 2)}  (${q.lab})`);
  return lines.join('\n') + '\n';
}

export function formatCoverage(bank: readonly Question[] = ALL_QUESTIONS): string {
  const table = coverage(bank);
  const rows = TOPICS.map((t) => {
    const c = table[t];
    return `  ${t.padEnd(12)} ${LEVELS.map((l) => String(c[l]).padStart(l.length)).join('  ')}`;
  });
  const kinds = KINDS.map((k) => `${k} ${bank.filter((q) => q.kind === k).length}`).join(', ');
  return [
    `  ${'topic'.padEnd(12)} ${LEVELS.join('  ')}`,
    ...rows,
    `\n  ${bank.length} questions: ${kinds}`,
  ].join('\n');
}

export function formatScore(known: number, total: number, missed: Question[]): string {
  const lines = [`You knew ${known} of ${total}.`];
  if (missed.length) {
    lines.push('', 'Go back to:');
    for (const q of missed) lines.push(`  ${q.id.padEnd(15)} ${q.files[0]}`);
  }
  return lines.join('\n');
}

/**
 * Spaced repetition (a Leitner system): each question sits in a box from 0 to 4. Known moves it up a
 * box and pushes its next review further away (1, 2, 4, 8 then 16 days); missed puts it back in box 0,
 * due tomorrow. Progress is keyed by question id, so it survives new questions being added.
 */
export const REVIEW_DAYS = [1, 2, 4, 8, 16] as const;

export interface Card {
  box: number;
  /** The day it is next due, as YYYY-MM-DD. */
  due: string;
}
export type Progress = Record<string, Card>;

const addDays = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The progress after one answer on `today`. */
export function review(progress: Progress, id: string, known: boolean, today: string): Progress {
  const box = known ? Math.min((progress[id]?.box ?? -1) + 1, REVIEW_DAYS.length - 1) : 0;
  return { ...progress, [id]: { box, due: addDays(today, known ? REVIEW_DAYS[box]! : 1) } };
}

/**
 * Questions for a review session: those due (or overdue) first, oldest due first, then ones never
 * seen; questions not yet due are left out. At most `count`.
 */
export function dueQuestions(
  questions: readonly Question[],
  progress: Progress,
  today: string,
  count = questions.length,
): Question[] {
  const due = questions
    .filter((q) => progress[q.id] && progress[q.id]!.due <= today)
    .sort((a, b) => progress[a.id]!.due.localeCompare(progress[b.id]!.due));
  const fresh = questions.filter((q) => !progress[q.id]);
  return [...due, ...fresh].slice(0, count);
}
