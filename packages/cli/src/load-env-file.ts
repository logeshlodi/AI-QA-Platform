// Imported first by bin.ts, so the repository's .env is read before any other module looks at
// process.env. Values already set in the shell win.
import { loadEnvFileIfPresent, repoEnvFile } from '@aiqa/shared';

loadEnvFileIfPresent(repoEnvFile(__dirname));
