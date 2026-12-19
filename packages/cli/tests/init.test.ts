import { describe, expect, it, vi } from 'vitest';
import { initAnswers, type Ask } from '../src/commands/init';

/** Answers the questions in order, recording each one asked. */
function scripted(answers: string[]) {
  const asked: string[] = [];
  const ask: Ask = async (q) => {
    asked.push(q);
    return answers.shift() ?? '';
  };
  return { ask, asked };
}

describe('aiqa init answers', () => {
  it('every answer can be a flag, so a pipeline needs no terminal', async () => {
    await expect(
      initAnswers('shop-tests', {
        type: 'mixed',
        uiUrl: 'https://shop.example.com',
        apiUrl: 'https://api.example.com',
        ci: 'gitlab',
        agents: true,
      }),
    ).resolves.toEqual({
      name: 'shop-tests',
      type: 'mixed',
      uiUrl: 'https://shop.example.com',
      apiUrl: 'https://api.example.com',
      ci: 'gitlab',
      agents: true,
    });
  });

  it('with no terminal and no --yes, names the flags still needed', async () => {
    await expect(initAnswers('shop-tests', { type: 'api' })).rejects.toThrow(
      'these answers need flags: --api-url, --ci, --agents',
    );
  });

  it('--yes takes the defaults for what is not given', async () => {
    await expect(initAnswers('shop-tests', { yes: true, ci: 'none' })).resolves.toMatchObject({
      type: 'web',
      uiUrl: 'https://www.saucedemo.com',
      apiUrl: undefined,
      ci: 'none',
      agents: false,
    });
  });

  it('asks only what the flags left out, and only what the type needs', async () => {
    const { ask, asked } = scripted(['api', '', 'azure', 'y']);
    const answers = await initAnswers('shop-tests', {}, ask);
    expect(answers).toMatchObject({
      type: 'api',
      uiUrl: undefined,
      apiUrl: 'https://restful-booker.herokuapp.com',
      ci: 'azure',
      agents: true,
    });
    expect(asked).toHaveLength(4);
    expect(asked.some((q) => q.includes('web app'))).toBe(false);
  });

  it('a wrong answer is asked again; a wrong flag stops at once', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ask, asked } = scripted([
      'desktop',
      'web',
      'not a url',
      'https://shop.example.com',
      '',
      'maybe',
      'n',
    ]);
    await expect(initAnswers('shop-tests', {}, ask)).resolves.toMatchObject({
      type: 'web',
      uiUrl: 'https://shop.example.com',
      ci: 'github',
      agents: false,
    });
    expect(asked).toHaveLength(7);
    log.mockRestore();
    await expect(initAnswers('shop-tests', { type: 'desktop' }, ask)).rejects.toThrow('--type "desktop"');
    await expect(initAnswers('Shop Tests', { yes: true })).rejects.toThrow('lower-case letters');
  });
});
