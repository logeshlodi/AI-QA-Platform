// aiqa quiz: lists interview questions with their answers, asks them one by one and scores them, or
// reviews the ones that are due.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  dueQuestions,
  formatAnswer,
  formatQuestion,
  formatScore,
  pickQuestions,
  review,
  type PickOptions,
  type Progress,
  type Question,
} from '@aiqa/interview-learning';
import { z } from 'zod';

/** Every question with its answer, for reading or printing. */
export function formatList(questions: Question[]): string {
  return questions
    .map((q, i) => formatQuestion(q, i + 1, questions.length) + '\n' + formatAnswer(q))
    .join('\n');
}

/** Ask each question, reveal the outline on Enter, and let the learner mark themselves. */
export async function runQuiz(
  options: PickOptions,
  io: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream } = {
    input: process.stdin,
    output: process.stdout,
  },
  chosen?: Question[],
): Promise<{ known: number; total: number; missed: Question[] }> {
  const questions = chosen ?? pickQuestions(options);
  // Lines are read through the iterator, which buffers them: piped or scripted answers are not lost.
  const rl = readline.createInterface({ input: io.input, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (prompt: string): Promise<string> => {
    io.output.write(prompt);
    const line = await lines.next();
    return line.done ? '' : String(line.value);
  };
  const say = (text: string) => io.output.write(text + '\n');
  const missed: Question[] = [];
  try {
    for (const [i, q] of questions.entries()) {
      say(formatQuestion(q, i + 1, questions.length));
      await ask('  (think it through, then press Enter) ');
      say('\n' + formatAnswer(q));
      const mark = (await ask('  Did your answer cover it? [y/n] ')).trim().toLowerCase();
      if (!mark.startsWith('y')) missed.push(q);
      say('');
    }
  } finally {
    rl.close();
  }
  const result = { known: questions.length - missed.length, total: questions.length, missed };
  say(formatScore(result.known, result.total, result.missed));
  return result;
}

/** Where a learner's spaced-repetition progress is kept, inside the repository's run-time folder. */
export const PROGRESS_FILE = path.join('.aiqa', 'quiz', 'progress.json');

const progressSchema = z.record(z.string(), z.object({ box: z.number().int().min(0), due: z.string() }));

/** The saved progress, or none: a missing or damaged file starts afresh rather than stopping the quiz. */
export function loadProgress(file = PROGRESS_FILE): Progress {
  if (!fs.existsSync(file)) return {};
  const parsed = progressSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  return parsed.success ? parsed.data : {};
}

export function saveProgress(progress: Progress, file = PROGRESS_FILE): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(progress, null, 2)}\n`);
}

/**
 * A spaced-repetition session: questions that are due (or new) among those matching the filters,
 * asked as usual, then each answer moves its question between boxes and the progress is saved.
 */
export async function runReview(
  options: PickOptions,
  today = new Date().toISOString().slice(0, 10),
  io?: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream },
  file = PROGRESS_FILE,
): Promise<{ known: number; total: number; missed: Question[] }> {
  const progress = loadProgress(file);
  const pool = pickQuestions({ ...options, count: undefined });
  const questions = dueQuestions(pool, progress, today, options.count);
  if (!questions.length) {
    (io?.output ?? process.stdout).write(
      'Nothing is due today. Come back tomorrow, or run without --review.\n',
    );
    return { known: 0, total: 0, missed: [] };
  }
  const result = await runQuiz(options, io, questions);
  const missed = new Set(result.missed.map((q) => q.id));
  saveProgress(
    questions.reduce((p, q) => review(p, q.id, !missed.has(q.id), today), progress),
    file,
  );
  return result;
}
