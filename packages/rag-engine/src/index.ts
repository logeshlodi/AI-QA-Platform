// @aiqa/rag-engine: retrieval over the repository's own knowledge (Phase 10, ADR 0020).
export * from './types';
export { contentHash } from './hash';
export * from './chunk';
export * from './embed/provider';
export { OllamaEmbedder, purposePrefix, type OllamaEmbedderOptions } from './embed/ollama';
export { FakeEmbedder, tokenize } from './embed/fake';
export * from './store/store';
export { MemoryVectorStore } from './store/memory';
export { SqliteVectorStore, RAG_SCHEMA } from './store/sqlite';
export * from './sources/files';
export * from './sources/records';
export * from './config';
export * from './indexer';
export * from './search';
export * from './context';
export * from './ask';
export * from './eval';
export * from './answer-eval';
