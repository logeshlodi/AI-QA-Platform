// What a server that answers questions needs, and no more: a web app bundles this entry, so it leaves
// out the chunkers (which load the TypeScript compiler), the sources and the evals. Import it as
// `@aiqa/rag-engine/serve`.
export { ask, checkCitations, NOT_IN_DOCS, type AskOptions, type AskOutcome } from './ask';
export { citeLabel, type ContextSource } from './context';
export { chooseEmbedder, openStore, RAG_INDEX_FILE, type EmbedderChoice } from './config';
export { DOCUMENT_KINDS, isoDay, searchFilterSchema } from './filter';
export type { SearchMode, SearchResult } from './search';
export type { EmbeddingProvider } from './embed/provider';
export type { VectorStore } from './store/store';
export type { Trust } from './types';
