// aiqa init: scaffolds a new test project from answers or flags, so a pipeline can run it without a
// terminal.
import {
  CI_SYSTEMS,
  DEFAULT_API_URL,
  DEFAULT_UI_URL,
  INIT_TYPES,
  needsApiUrl,
  needsUiUrl,
  projectNameProblem,
  urlProblem,
  type CiSystem,
  type InitAnswers,
  type InitType,
} from '@aiqa/templates';
import path from 'node:path';
import readline from 'node:readline/promises';

/** The flags `aiqa init` takes: every question has one, so a pipeline never needs a terminal. */
export interface InitFlags {
  type?: string;
  uiUrl?: string;
  apiUrl?: string;
  ci?: string;
  agents?: boolean;
  /** Take the default for every answer not given, and ask nothing. */
  yes?: boolean;
}

/** Asks one question and returns the typed answer ('' for Enter). */
export type Ask = (question: string) => Promise<string>;

const DEFAULTS = { type: 'web' as InitType, ci: 'github' as CiSystem, agents: false };

function oneOf<T extends string>(label: string, value: string, allowed: readonly T[]): T {
  const v = value.trim().toLowerCase();
  if ((allowed as readonly string[]).includes(v)) return v as T;
  throw new Error(`${label} "${value}": choose one of ${allowed.join(', ')}.`);
}

function yesNo(value: string, fallback: boolean): boolean {
  const v = value.trim().toLowerCase();
  if (v === '') return fallback;
  if (/^y(es)?$/.test(v)) return true;
  if (/^no?$/.test(v)) return false;
  throw new Error(`"${value}": answer yes or no.`);
}

/**
 * The answers, from the flags first; any left out are asked when there is a terminal (`ask`), taken
 * from the defaults with `--yes`, and otherwise named in the error, so a pipeline knows which flag to add.
 * A question asked again after a wrong answer would hide a typo in a flag, so a wrong flag stops here.
 */
export async function initAnswers(name: string, flags: InitFlags, ask?: Ask): Promise<InitAnswers> {
  const problem = projectNameProblem(name);
  if (problem) throw new Error(`Project name "${name}": ${problem}.`);
  const missing: string[] = [];
  const question = async <T>(
    flag: string,
    text: string,
    parse: (answer: string) => T,
    fallback: T,
  ): Promise<T> => {
    if (flags.yes) return fallback;
    if (!ask) {
      missing.push(flag);
      return fallback;
    }
    // A wrong answer is asked again; a wrong flag (above) is not.
    for (;;) {
      try {
        return parse(await ask(text));
      } catch (error) {
        console.log(`  ${(error as Error).message}`);
      }
    }
  };

  const type =
    flags.type !== undefined
      ? oneOf('--type', flags.type, INIT_TYPES)
      : await question(
          '--type',
          `What do the tests check? ${INIT_TYPES.join(', ')} [${DEFAULTS.type}] `,
          (a) => (a.trim() === '' ? DEFAULTS.type : oneOf('Type', a, INIT_TYPES)),
          DEFAULTS.type,
        );
  const address = (label: string, fallback: string) => (a: string) => {
    const v = a.trim() || fallback;
    const p = urlProblem(v);
    if (p) throw new Error(`${label} "${v}": ${p}.`);
    return v;
  };
  // A flag is checked as it is; a typed answer is asked again until it is an address.
  const askAddress = (
    flag: string,
    value: string | undefined,
    label: string,
    where: string,
    fallback: string,
  ) =>
    value === undefined
      ? question(flag, `Where is ${where}? [${fallback}] `, address(label, fallback), fallback)
      : address(flag, fallback)(value);
  const uiUrl = needsUiUrl(type)
    ? await askAddress('--ui-url', flags.uiUrl, 'UI address', 'the web app', DEFAULT_UI_URL)
    : undefined;
  const apiUrl = needsApiUrl(type)
    ? await askAddress('--api-url', flags.apiUrl, 'API address', 'the API', DEFAULT_API_URL)
    : undefined;
  const ci =
    flags.ci !== undefined
      ? oneOf('--ci', flags.ci, CI_SYSTEMS)
      : await question(
          '--ci',
          `Which CI system runs them? ${CI_SYSTEMS.join(', ')} [${DEFAULTS.ci}] `,
          (a) => (a.trim() === '' ? DEFAULTS.ci : oneOf('CI system', a, CI_SYSTEMS)),
          DEFAULTS.ci,
        );
  const agents =
    flags.agents ??
    (await question(
      '--agents',
      "Should the platform's agents read its results (JSON report and product name)? [y/N] ",
      (a) => yesNo(a, DEFAULTS.agents),
      DEFAULTS.agents,
    ));
  if (missing.length)
    throw new Error(
      `No terminal to ask on, so these answers need flags: ${missing.join(', ')} (or --yes for the defaults).`,
    );
  return { name, type, uiUrl, apiUrl, ci, agents };
}

/** Asks on the terminal, or undefined when there is none (a pipeline, a pipe). */
export function terminalAsk(): { ask?: Ask; close: () => void } {
  if (!process.stdin.isTTY) return { close: () => {} };
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return { ask: (q) => rl.question(q), close: () => rl.close() };
}

export function initSummary(answers: InitAnswers, dir: string, files: number): string {
  const rel = path.relative(process.cwd(), dir) || '.';
  return [
    `Created ${answers.type} project "${answers.name}" in ${dir} (${files} files).`,
    '',
    `  cd ${rel}`,
    '  npm install',
    '  npx playwright install chromium',
    '  npm run test:smoke',
    '',
    answers.ci === 'none' ? 'No pipeline file: pass --ci to add one.' : `Pipeline: ${answers.ci}.`,
    answers.agents ? `Agents: on, as product "${answers.name}" (see README.md).` : 'Agents: off.',
  ].join('\n');
}
