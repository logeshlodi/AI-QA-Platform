# Installation

From nothing to a green test in about 15 minutes. You need two programs, Node.js and Git, and an
internet connection; nothing here costs money. To skip the installing, use a dev container (step 0).

## 0. Or install nothing: open it in a dev container

A **dev container** is the repository with everything it needs (Node.js, pnpm's dependencies and the
three browsers) already set up inside a container. [`.devcontainer/devcontainer.json`](../../.devcontainer/devcontainer.json)
describes it; it starts from the same Playwright image CI uses.

| Where                 | How                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| In the browser        | On the repository's GitHub page: **Code** > **Codespaces** > **Create codespace on main**. Free hours come with a GitHub account. |
| In VS Code on your PC | Install Docker Desktop and the **Dev Containers** extension, open the folder, then **Reopen in Container**.                       |

The first start installs the dependencies (a few minutes); the terminal then says what to run:

```bash
npx pnpm lab 00        # your first test: docs/learning/first-test-in-15-minutes.md
npx pnpm test:unit     # the unit tests, no browser
npx pnpm test:smoke    # the SauceDemo smoke in the three browsers
```

The Docker stack (`pnpm stack:up`) does not run inside the container; for the data suites, install
on your machine as below.

## 1. Install Node.js 24 and Git

**Node.js** runs the tests and every tool in the repository. **Git** downloads the code and keeps it
up to date.

| Your computer | Commands (run in a terminal)                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Windows       | `winget install OpenJS.NodeJS.LTS Git.Git` (or the installers from nodejs.org and git-scm.com), then open a new terminal |
| macOS         | `brew install node@24 git` ([Homebrew](https://brew.sh) first if you do not have it)                                     |
| Linux         | Node 24 from [NodeSource](https://github.com/nodesource/distributions) or `nvm install 24`; `sudo apt install git`       |

Check both:

```bash
node --version     # v24.x (v22.22 or later also works)
git --version      # any recent version
```

Several Node versions on one machine? Use a version manager (`nvm` on macOS and Linux,
`nvm-windows` on Windows) and run `nvm use` in the repository: it reads `.nvmrc` (Node 24).

## 2. Get the code

```bash
git clone https://github.com/logeshlodi/AI-QA-Platform.git
cd AI-QA-Platform
```

## 3. Install and run the first tests

```bash
npx pnpm quickstart
```

This checks your machine, installs the dependencies (pnpm comes with the repository; nothing to
install globally), downloads Chromium, Firefox and WebKit, runs the unit tests (no browser, no
network) and one smoke test in Chromium against a live demo site. It stops at the first problem and
tells you what to do.

The same, step by step, if you prefer to see each part:

```bash
npx -y pnpm@10.34.9 install --frozen-lockfile    # dependencies, exactly as the lockfile pins them
npx pnpm browsers                                 # the three browser engines (about 500 MB, once)
npx pnpm test:unit                                # engines and tools, about 15 seconds
npx pnpm test:smoke                               # the SauceDemo smoke on every browser project
```

## 4. Optional: an editor

[VS Code](https://code.visualstudio.com/) with the extensions the repository recommends (it offers
them when you open the folder): Playwright Test, ESLint, Prettier and Vitest. You can then run a
single test from the editor, with a browser window, and step through it.

## If something goes wrong

- **Windows: `EPERM ... symlink` during install.** Close VS Code and run
  `powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1`, which retries the install.
- **A demo site is down.** Its specs are skipped with a `target-down` note, not failed. Try again later.
- Anything else: [troubleshooting](../troubleshooting.md).

Next: [local set-up](local.md), every suite and report on your machine.
