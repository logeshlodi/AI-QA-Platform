import { expect, type Page } from '@playwright/test';
import { z } from 'zod';
import { LoginPage } from '../login.page';

/**
 * The keyword-driven style's two halves: the keywords (each a name and the code it runs, written
 * once) and the reader that turns a .tsv file of keyword lines into named tests. Robot Framework
 * works this way at scale; this is the idea in a few lines.
 */

type Keyword = (page: Page, argument: string) => Promise<void>;

export const KEYWORDS: Record<string, Keyword> = {
  'Open the login page': async (page) => {
    await new LoginPage(page).open();
  },
  'Sign in as': async (page, username) => {
    await new LoginPage(page).signInAs(username);
  },
  'The page title is': async (page, title) => {
    await expect(new LoginPage(page).title).toHaveText(title);
  },
  'The error says': async (page, message) => {
    await expect(new LoginPage(page).error).toContainText(message);
  },
};

const Step = z.object({
  keyword: z.string().refine((name) => name in KEYWORDS, { message: 'is not a known keyword' }),
  argument: z.string(),
  line: z.number(),
});
export type KeywordStep = z.infer<typeof Step>;
export interface KeywordTest {
  name: string;
  steps: KeywordStep[];
}

/** The tests in a keyword file. An unknown keyword fails here, naming the line, before any test runs. */
export function parseKeywordFile(text: string): KeywordTest[] {
  const tests: KeywordTest[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trimEnd();
    if (line === '' || line.startsWith('#')) return;
    const [keyword = '', argument = ''] = line.split('\t');
    if (keyword === 'Test') {
      tests.push({ name: argument, steps: [] });
      return;
    }
    const current = tests.at(-1);
    if (!current) throw new Error(`line ${index + 1}: a keyword before the first "Test" line`);
    const step = Step.safeParse({ keyword, argument, line: index + 1 });
    if (!step.success) throw new Error(`line ${index + 1}: "${keyword}" ${step.error.issues[0]?.message}`);
    current.steps.push(step.data);
  });
  return tests;
}
