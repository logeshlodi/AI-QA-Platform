// lint-staged (the pre-commit hook): fix and format the staged files.
// Files go in batches of 25 with paths relative to the repository: a large commit passed as one
// command of absolute paths overruns Windows' 8,191-character command-line limit ("The command
// line is too long"), and the commit fails.
import path from 'node:path';

const BATCH = 25;
const commands = (tool, files) => {
  const quoted = files.map((f) => JSON.stringify(path.relative(process.cwd(), f).replaceAll('\\', '/')));
  const out = [];
  for (let i = 0; i < quoted.length; i += BATCH) out.push(`${tool} ${quoted.slice(i, i + BATCH).join(' ')}`);
  return out;
};

export default {
  '*.{ts,mjs}': (files) => [...commands('eslint --fix', files), ...commands('prettier --write', files)],
  '*.{json,md,yml,yaml}': (files) => commands('prettier --write', files),
};
