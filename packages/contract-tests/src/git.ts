import { execFileSync } from 'node:child_process';

/**
 * The build's identity for the Pact Broker: the git commit is the version, and the branch is the
 * branch. CI sets GIT_COMMIT and GIT_BRANCH (a pull request's checkout has a detached HEAD).
 */
const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();

export const gitVersion = (): string => process.env.GIT_COMMIT ?? git('rev-parse', 'HEAD');
export const gitBranch = (): string => process.env.GIT_BRANCH ?? git('rev-parse', '--abbrev-ref', 'HEAD');
