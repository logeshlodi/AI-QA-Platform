// Collects the questions the learning chapters already ask, with their answers, into the interview
// bank (`pnpm learning:questions`), so `aiqa quiz` covers every chapter. It reads each chapter on the
// template: the Interview, Coding and Scenario questions of every concept, the quiz, and the
// Playwright course's question bank. It writes packages/interview-learning/src/chapter-questions.ts;
// `--check` (CI) fails when that file is not what the chapters say today.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'docs', 'learning');
export const OUT = 'packages/interview-learning/src/chapter-questions.ts';

/** The quiz topic for a chapter, from where it lives. */
export function topicOf(file) {
  const byFile = {
    '01-locators.md': 'locators',
    '02-playwright-features.md': 'network',
    '04-api-testing.md': 'api',
    '05-self-healing-and-ai.md': 'ai',
    '06-data-and-messaging.md': 'data',
    '07-performance.md': 'performance',
    '08-contracts.md': 'contracts',
    '09-security.md': 'security',
    '10-ci-and-platform.md': 'platform',
    '11-test-agents.md': 'agents',
    '13-testing-ai-features.md': 'ai',
    '14-rag-for-testers.md': 'rag',
    '15-agentic-ai-for-testers.md': 'agents',
    '16-integrations-and-delivery.md': 'integrations',
    '17-showing-your-work.md': 'portfolio',
    'courses/playwright/01-locators-actions-assertions.md': 'locators',
    'courses/playwright/04-debugging-and-reports.md': 'waiting',
    'courses/playwright/05-the-network.md': 'network',
    'courses/playwright/07-quality-checks.md': 'performance',
    'courses/playwright/08-architecture-mcp-healing.md': 'ai',
    'courses/ai/02-rag-vector-stores-agents.md': 'rag',
    'courses/ai/03-evaluation-guardrails-hallucination.md': 'agents',
    'courses/testing-types/02-performance-load-chaos.md': 'performance',
    'courses/testing-types/03-accessibility-security-visual-mobile.md': 'security',
  };
  if (byFile[file]) return byFile[file];
  const folder = file.split('/').slice(0, 2).join('/');
  const byFolder = {
    'level-0': 'foundations',
    'courses/typescript': 'typescript',
    'courses/ai': 'ai',
    'courses/ci-cd': 'platform',
    'courses/docker': 'platform',
    'courses/kubernetes': 'platform',
    'courses/reporting': 'platform',
  };
  return byFolder[folder] ?? byFolder[file.split('/')[0]] ?? 'framework';
}

const LEVEL_WORDS = ['beginner', 'intermediate', 'advanced', 'architect'];

/** The lowest and highest level a "Difficulty" line names, such as "Beginner to intermediate". */
export function levelsOf(difficulty) {
  const found = LEVEL_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(difficulty));
  return { low: found[0] ?? 'intermediate', high: found.at(-1) ?? 'intermediate' };
}

const TROUBLE =
  /\b(fail\w*|flak\w*|wrong|slow\w*|broke\w*|breaks|error\w*|timeout|crash\w*|stuck|missing|empty|lost|loses|leak\w*|noisy|nothing|never|refused|misses)\b/i;

/** A question's kind, from its label in the chapter and its wording. */
export function kindOf(label, question) {
  if (label === 'Coding') return 'coding';
  if (label === 'Scenario') return TROUBLE.test(question) ? 'debugging' : 'scenario';
  if (/^(write|draw|design)\b/i.test(question)) return 'coding';
  return 'concept';
}

/** Markdown inline text as plain text: links become their text, emphasis marks go. */
export function plain(text) {
  return text
    .replaceAll(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** A stable numeric id from the chapter and the question, so a learner's progress survives edits elsewhere. */
export function idOf(topic, file, question) {
  const hash = createHash('sha256').update(`${file}|${question}`).digest('hex');
  return `${topic}-${1_000_000 + (Number.parseInt(hash.slice(0, 8), 16) % 8_999_999)}`;
}

/** Splits "Question <details><summary>Answer</summary>answer</details>" into its two parts. */
function questionAndAnswer(text) {
  const m = /^(.*?)\s*<details><summary>Answer<\/summary>\s*([\s\S]*?)\s*<\/details>/.exec(text);
  return m ? { question: plain(m[1]), answer: plain(m[2]) } : undefined;
}

/** The items of a list block, each item's wrapped lines joined into one. */
function items(lines, start) {
  const out = [];
  for (const line of lines) {
    if (start.test(line)) out.push(line.replace(start, ''));
    else if (out.length && /^\s+\S/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

/** Every question a chapter asks, with its answer, as bank questions. */
export function questionsIn(file, markdown) {
  const topic = topicOf(file);
  const { low, high } = levelsOf(/\*\*Difficulty:\*\*\s*(.+)$/m.exec(markdown)?.[1] ?? '');
  const sections = markdown.split(/^(?=## )/m);
  const found = [];
  const add = (question, answer, level, kind) =>
    found.push({
      id: idOf(topic, file, question),
      topic,
      level,
      kind,
      question,
      outline: [answer],
      files: [`docs/learning/${file}`],
    });

  for (const section of sections) {
    const heading = /^## (.+)$/m.exec(section)?.[1] ?? '';
    if (heading.startsWith('Concept:')) {
      const block = section.split(/^### Questions\s*$/m)[1]?.split(/^#{2,3} /m)[0] ?? '';
      for (const item of items(block.split('\n'), /^- (?=\*\*(?:Interview|Coding|Scenario):\*\*)/)) {
        const label = /^\*\*(Interview|Coding|Scenario):\*\*\s*/.exec(item);
        const qa = label && questionAndAnswer(item.slice(label[0].length));
        if (qa)
          add(qa.question, qa.answer, label[1] === 'Scenario' ? high : low, kindOf(label[1], qa.question));
      }
    } else if (heading === 'Quiz') {
      for (const item of items(section.split('\n'), /^\d+\.\s+/)) {
        const qa = questionAndAnswer(item);
        if (qa) add(qa.question, qa.answer, low, kindOf('Quiz', qa.question));
      }
    } else if (heading === 'Question bank') {
      for (const part of section.split(/^### /m).slice(1)) {
        const level = levelsOf(part.split('\n')[0]).low;
        for (const item of items(part.split('\n'), /^\d+\.\s+/)) {
          const qa = questionAndAnswer(item);
          if (qa) add(qa.question, qa.answer, level, kindOf('Bank', qa.question));
        }
      }
    }
  }
  return found;
}

/** The TypeScript source of the generated file. */
export function render(questions) {
  return [
    '// Generated by `pnpm learning:questions` from the questions in the learning chapters. Do not edit:',
    '// change the chapter and run the script again (CI checks this file is in step).',
    "import type { Question } from './types';",
    '',
    '/** Questions the chapters ask, with their answers; `files` is the chapter that teaches it. */',
    `export const CHAPTER_QUESTIONS: readonly Question[] = ${JSON.stringify(questions, null, 2)};`,
    '',
  ].join('\n');
}

/** Every chapter on the template, sorted, with its questions. */
export function collect() {
  const files = fs
    .readdirSync(DIR, { recursive: true })
    .map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => f.endsWith('.md') && !f.startsWith('repo-guide/') && f !== 'chapter-template.md')
    .filter((f) => /^Chapter-template: v1\s*$/m.test(fs.readFileSync(path.join(DIR, f), 'utf8')))
    .sort((a, b) => a.localeCompare(b));
  return files.flatMap((f) => questionsIn(f, fs.readFileSync(path.join(DIR, f), 'utf8')));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { format, resolveConfig } = await import('prettier');
  const questions = collect();
  // Formatted with the repository's own Prettier settings, so `prettier --check .` passes on it.
  const options = { ...(await resolveConfig(path.join(ROOT, OUT))), filepath: path.join(ROOT, OUT) };
  const source = await format(render(questions), options);
  const target = path.join(ROOT, OUT);
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    if (current !== source) {
      console.error(
        `${OUT} — out of step with the chapters, which breaks "the bank matches the chapters": aiqa quiz asks old questions. Run pnpm learning:questions and commit the file.`,
      );
      process.exit(1);
    }
    console.log(`learning:questions --check: ${questions.length} chapter questions, in step.`);
  } else {
    fs.writeFileSync(target, source);
    console.log(`learning:questions: ${questions.length} questions from the chapters, written to ${OUT}.`);
  }
}
