import path from 'node:path';

/**
 * Run-time files (target status, saved logins, heal history), git-ignored: under this package in the
 * monorepo, and under the project that runs the suites when the package is installed from a registry.
 */
export const PACKAGE_ROOT = __dirname.split(path.sep).includes('node_modules')
  ? process.cwd()
  : path.resolve(__dirname, '..');
export const HISTORY_DIR = path.join(PACKAGE_ROOT, '.aiqa');
export const TARGET_STATUS_FILE = path.join(HISTORY_DIR, 'targets.json');
export const SAUCE_AUTH_FILE = path.join(HISTORY_DIR, 'auth', 'saucedemo-standard.json');
export const paths = { lighthouseReports: path.join(PACKAGE_ROOT, 'lighthouse-report') };
