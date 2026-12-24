// Where the MCP server's tools read their data: the run history, heals, specs and knowledge index on this
// machine. Tests pass their own data instead.
import fs from 'node:fs';
import path from 'node:path';
import { chooseModel, JsonlDecisionStore, JsonlRunLog } from '@aiqa/ai-agents';
import {
  chooseEmbedder,
  knowledgeRetriever,
  lookupThenSearch,
  openStore,
  type SearchFilter,
} from '@aiqa/rag-engine';
import { HISTORY_DIR, openRunHistory } from '@aiqa/reporting-engine';
import { createHealRepository, readPatchableSources, type SourceFile } from '@aiqa/self-healing-engine';
import { loadEnv } from '@aiqa/shared';
import type { PlatformData } from './server';

/** Heal audit kept by the UI framework: packages/mcp-server/src -> ../../playwright-framework/.aiqa */
export const HEAL_DIR = path.resolve(__dirname, '..', '..', 'playwright-framework', '.aiqa');

const REPO = path.resolve(__dirname, '..', '..', '..');
/** Where heals are made permanent: the UI framework's page objects and the mobile framework's screens. */
const PATCHABLE_PACKAGES = ['packages/playwright-framework', 'packages/mobile-framework'];

/** The patchable sources, paths relative to the repository; read again on each call, as files change. */
export function repoSources(root = REPO): SourceFile[] {
  return PATCHABLE_PACKAGES.flatMap((pkg) =>
    readPatchableSources(path.join(root, pkg)).map((f) => ({ ...f, path: `${pkg}/${f.path}` })),
  );
}

/** The specs and page object the generator copies the style of, as `aiqa agents generate` shows them. */
const EXAMPLES = [
  'tests/seed.spec.ts',
  'tests/journeys/checkout.spec.ts',
  'src/pages/saucedemo/inventory.page.ts',
];

export function frameworkExamples(root = REPO): { path: string; code: string }[] {
  const framework = path.join(root, 'packages', 'playwright-framework');
  return EXAMPLES.filter((p) => fs.existsSync(path.join(framework, p))).map((p) => ({
    path: p,
    code: fs.readFileSync(path.join(framework, p), 'utf8'),
  }));
}

/** The laptop's own data: run history, heal audit, the configured model, the agent run log. */
export function localData(): PlatformData {
  return {
    runs: () => {
      const repo = openRunHistory(HISTORY_DIR);
      try {
        return repo.listRuns(50);
      } finally {
        repo.close();
      }
    },
    heals: () => {
      const repo = createHealRepository(HEAL_DIR);
      try {
        return repo.listEvents();
      } finally {
        repo.close();
      }
    },
    sources: () => repoSources(),
    root: REPO,
    examples: () => frameworkExamples(),
    timeoutMs: loadEnv().AGENT_TIMEOUT_MS,
    model: chooseModel(loadEnv()),
    log: new JsonlRunLog(),
    decisions: new JsonlDecisionStore(),
    // Off unless RAG_ENABLED is true and the index exists, like the agents' retrieve tool (ADR 0004).
    knowledge: knowledgeRetriever().retriever ? searchIndex : undefined,
  };
}

/** Opens the index for one search and closes it again: the server may run for hours while it is rebuilt. */
async function searchIndex(query: string, topK: number, filter: SearchFilter) {
  const store = openStore();
  try {
    const { embedder } = await chooseEmbedder('auto');
    return await lookupThenSearch({ store, embedder, query, topK, filter });
  } finally {
    await store.close();
  }
}
