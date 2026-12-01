#!/usr/bin/env node
// Checks an output of this skill against its schema and, with --expected, against an eval:
//   node scripts/check-output.mjs <output.json> [--expected evals/expected.json]
// The logic is shared by every skill and by `aiqa agents eval kit`: scripts/ai-kit/skill-output.mjs.
import { fileURLToPath } from 'node:url';

const skillDir = fileURLToPath(new URL('..', import.meta.url));
const { main } = await import(new URL('../../../../scripts/ai-kit/skill-output.mjs', import.meta.url).href);
process.exitCode = main(skillDir, process.argv.slice(2));
