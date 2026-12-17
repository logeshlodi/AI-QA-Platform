// The ES module face of the sharp stand-in: see index.cjs for why it exists.
export default function sharp() {
  throw new Error('Image processing is not installed: AI-QA-Platform uses Transformers.js for text only.');
}
