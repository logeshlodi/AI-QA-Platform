import { PgVectorStore, storeContract } from '../../../rag-engine/src';
import { test } from '../../src/fixtures';
import { stack } from '../../src/stack';

// The knowledge index on pgvector (Phase 10 R4, ADR 0020): the same contract the SQLite and memory
// stores pass in the unit tests (packages/rag-engine/src/store/contract.ts), here against the stack's
// rag-db container. Each check runs in a Postgres schema of its own, dropped afterwards.

const url = stack.ragDatabaseUrl;

test.describe(
  'knowledge index on pgvector',
  { tag: ['@postgres', '@rag', '@regression', '@team-platform'] },
  () => {
    test.skip(url === 'none', 'no rag-db where this runs (RAG_TEST_DATABASE_URL=none)');

    const checks = storeContract(
      () => new PgVectorStore(url, `rag_contract_${Math.random().toString(36).slice(2, 10)}`),
      async (store) => {
        await (store as PgVectorStore).dropSchema();
        await store.close();
      },
    );
    for (const check of checks) test(check.name, check.run);
  },
);
