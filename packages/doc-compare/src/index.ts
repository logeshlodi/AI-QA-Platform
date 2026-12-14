/**
 * @aiqa/doc-compare: documents compared with a baseline, every difference said in words.
 * The Playwright expect with these matchers is in '@aiqa/doc-compare/playwright'; for Vitest,
 * `expect.extend(docMatchers)`.
 */
export * from './tables';
export * from './excel';
export * from './text';
export * from './pdf';
export * from './word';
export * from './structured';
export * from './images';
export * from './matchers';
