// Unit tests for parsing the environment and resolving a test target.
import { describe, expect, it } from 'vitest';
import { ConfigError, parseEnv, resolveTarget } from '../src';

describe('parseEnv', () => {
  it('applies safe defaults when nothing is set', () => {
    const env = parseEnv({});
    expect(env).toMatchObject({ HEAL_MODE: 'suggest', HEAL_THRESHOLD: 0.75, AI_ENABLED: false, CI: false });
  });

  it('coerces strings to typed values', () => {
    const env = parseEnv({ AI_ENABLED: 'true', HEAL_THRESHOLD: '0.9', CI: 'true', HEAL_MODE: 'runtime' });
    expect(env).toMatchObject({ AI_ENABLED: true, HEAL_THRESHOLD: 0.9, CI: true, HEAL_MODE: 'runtime' });
  });

  it('leaves every integration unset by default and checks the ones that are set', () => {
    const none = parseEnv({});
    expect([none.JIRA_BASE_URL, none.AZURE_BOARDS_URL, none.SLACK_WEBHOOK_URL]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(
      parseEnv({ JIRA_BASE_URL: 'https://shop.atlassian.net', JIRA_EMAIL: 'tester@example.com' }),
    ).toMatchObject({ JIRA_BASE_URL: 'https://shop.atlassian.net', JIRA_EMAIL: 'tester@example.com' });
    expect(() => parseEnv({ JIRA_EMAIL: 'not an e-mail' })).toThrow(/JIRA_EMAIL/);
    expect(() => parseEnv({ SLACK_WEBHOOK_URL: 'hooks.slack.com' })).toThrow(/SLACK_WEBHOOK_URL/);
  });

  it('rejects an unknown heal mode and names the variable', () => {
    expect(() => parseEnv({ HEAL_MODE: 'always' })).toThrow(ConfigError);
    expect(() => parseEnv({ HEAL_MODE: 'always' })).toThrow(/HEAL_MODE/);
  });

  it('rejects a threshold outside 0..1', () => {
    expect(() => parseEnv({ HEAL_THRESHOLD: '1.5' })).toThrow(/HEAL_THRESHOLD/);
  });

  it('keeps retrieval off with a local model and a SQLite index unless told otherwise', () => {
    expect(parseEnv({})).toMatchObject({
      RAG_ENABLED: false,
      RAG_EMBED_MODEL: 'all-minilm',
      RAG_STORE: 'sqlite',
      RAG_TOP_K: 6,
      RAG_CHUNK_SIZE: 800,
      RAG_MIN_SIMILARITY: 0.3,
      RAG_RERANK_MODEL: 'Xenova/bge-reranker-base',
      RAG_AGENTS: 'planner,healing-review',
    });
    expect(
      parseEnv({
        RAG_ENABLED: '1',
        RAG_STORE: 'pgvector',
        RAG_DATABASE_URL: 'postgres://aiqa:aiqa@rag-db:5432/rag',
        RAG_TOP_K: '4',
      }),
    ).toMatchObject({
      RAG_ENABLED: true,
      RAG_STORE: 'pgvector',
      RAG_DATABASE_URL: 'postgres://aiqa:aiqa@rag-db:5432/rag',
      RAG_TOP_K: 4,
    });
    expect(parseEnv({}).RAG_DATABASE_URL).toBeUndefined();
  });

  it('refuses a retrieval store it does not know and a top-k outside 1..20', () => {
    expect(() => parseEnv({ RAG_STORE: 'qdrant' })).toThrow(/RAG_STORE/);
    expect(() => parseEnv({ RAG_TOP_K: '0' })).toThrow(/RAG_TOP_K/);
    expect(() => parseEnv({ RAG_MIN_SIMILARITY: '1.5' })).toThrow(/RAG_MIN_SIMILARITY/);
  });
});

describe('resolveTarget', () => {
  it('returns the hosted URL by default', () => {
    expect(resolveTarget('saucedemo', {}).baseUrl).toBe('https://www.saucedemo.com');
  });

  it('lets an environment variable point a target at a local copy', () => {
    const t = resolveTarget('restfulBooker', { TARGET_RESTFUL_BOOKER_URL: 'http://localhost:3001/' });
    expect(t.baseUrl).toBe('http://localhost:3001');
    expect(t.healthPath).toBe('/ping');
  });
});
