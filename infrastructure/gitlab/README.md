# GitLab CI

[`.gitlab-ci.yml`](../../.gitlab-ci.yml) runs the quality gate (ESLint, Prettier, type-check, unit
tests) and the API suite, the same commands as GitHub Actions' `quality` and `api` jobs, on GitLab's
shared Linux runners. It runs on merge requests, on the default branch and by hand. JUnit results
show in the merge request's test report, and the Playwright report is kept as an artifact.

## Running it on gitlab.com

1. Sign in to gitlab.com with a free account. gitlab.com may ask you to verify the account before
   its shared runners take your jobs.
2. **New project → Run CI/CD for external repository → GitHub**, and pick this repository. GitLab
   mirrors it and runs the pipeline on every push; or **Import project** for a one-off copy.
3. **Build → Pipelines → Run pipeline** on `main` for the first run.

No variables are needed: the API suite runs against the public demo APIs, as it does on GitHub.

## How it differs from GitHub Actions

- One `node:24` image for every job instead of the setup action: pnpm is installed at the version
  `package.json` pins, and its store is cached per lockfile (only `lint` saves the cache).
- `needs:` lets the API job start as soon as the three quality jobs pass, as `needs: quality` does
  on GitHub.
- No browsers: the UI suites stay on GitHub Actions, Jenkins and Azure DevOps.
