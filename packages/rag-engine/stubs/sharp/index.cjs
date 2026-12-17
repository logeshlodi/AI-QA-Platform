// Stands in for sharp under Transformers.js (packages/rag-engine/src/rerank.ts). Transformers.js
// imports sharp when it loads, for image models; the reranker reads text only. The real sharp ships
// LGPL-3.0 libvips binaries, which the licence check keeps out, so this stub takes its place.
// Calling it means an image model was asked for, which nothing in this repository does.
module.exports = function sharp() {
  throw new Error('Image processing is not installed: AI-QA-Platform uses Transformers.js for text only.');
};
