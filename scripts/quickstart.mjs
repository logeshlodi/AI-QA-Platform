#!/usr/bin/env node
// One command from a fresh clone to a green test run, for anyone new to the repository:
//
//   node scripts/quickstart.mjs            check the machine, install, browsers, unit tests, one smoke test
//   node scripts/quickstart.mjs --check    only check the machine and say what is missing
//   node scripts/quickstart.mjs --stack    also start the Docker stack and run the data suites
//
// (`npx pnpm quickstart` runs the same.) It uses Node's own modules only, so it works before
// `pnpm install`. Every step prints what it does and why; the first failure stops the run with the
// command to try by hand and the page of the set-up guide that explains it.
import { execSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** `v24.22.3` -> [24, 22, 3]; anything unreadable -> undefined. */
export function parseVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

/** The same rule as `engines` in package.json: 22.22 or later on 22, or 24.6 and later. */
export function nodeSupported(version) {
  const v = parseVersion(version);
  if (!v) return false;
  const [major, minor] = v;
  if (major === 22) return minor >= 22;
  if (major === 24) return minor >= 6;
  return major > 24;
}

/** What each tool is for, and whether the run can go on without it. */
export const TOOLS = [
  {
    name: 'Node.js',
    command: 'node --version',
    required: true,
    why: 'runs everything',
    guide: 'docs/setup/installation.md',
  },
  {
    name: 'Git',
    command: 'git --version',
    required: true,
    why: 'gets and updates the code',
    guide: 'docs/setup/installation.md',
  },
  {
    name: 'Docker',
    command: 'docker version --format "{{.Server.Version}}"',
    required: false,
    why: 'the order service, databases and Kafka for the data suites (--stack)',
    guide: 'docs/setup/docker.md',
  },
  {
    name: 'Ollama',
    command: 'ollama --version',
    required: false,
    why: 'the optional local model for the AI features; everything works without it',
    guide: 'docs/setup/local.md',
  },
];

/** The steps a run will take, in order, for the options given. */
export function plan({ check = false, stack = false } = {}) {
  if (check) return [];
  const steps = [
    { title: 'Install the dependencies', command: 'npx -y pnpm@10.34.9 install --frozen-lockfile' },
    { title: 'Download the browsers', command: 'npx pnpm browsers' },
    { title: 'Run the unit tests (no browser, no network)', command: 'npx pnpm test:unit' },
    {
      title: 'Run one smoke test in Chromium against a live demo site',
      command:
        'npx pnpm --filter @aiqa/playwright-framework exec playwright test --project=chromium --grep @smoke',
    },
  ];
  if (stack)
    steps.push(
      { title: 'Start the Docker stack', command: 'npx pnpm stack:up' },
      { title: 'Run the data and messaging suites', command: 'npx pnpm test:data' },
    );
  return steps;
}

function probe(command) {
  try {
    return execSync(command, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

function main(args) {
  const options = { check: args.includes('--check'), stack: args.includes('--stack') };
  console.log('AI-QA-Platform quick start\n\nChecking this machine:');
  let missingRequired = false;
  for (const tool of TOOLS) {
    const found = probe(tool.command);
    const ok = tool.name === 'Node.js' ? nodeSupported(found) : Boolean(found);
    const mark = ok ? 'ok     ' : tool.required ? 'MISSING' : 'absent ';
    console.log(`  ${mark} ${tool.name.padEnd(8)} ${found ?? ''}  (${tool.why})`);
    if (!ok && tool.name === 'Node.js' && found)
      console.log('          Node 24 LTS is needed (22.22+ also works): see docs/setup/installation.md');
    if (!ok && (tool.required || (tool.name === 'Docker' && options.stack))) {
      missingRequired = true;
      console.log(`          How to install it: ${tool.guide}`);
    }
  }
  if (missingRequired) {
    console.log('\nInstall what is missing above, then run this again.');
    process.exit(1);
  }
  const steps = plan(options);
  if (steps.length === 0) {
    console.log('\nThis machine is ready. Run without --check to install and run the first tests.');
    return;
  }
  steps.forEach((step, i) => {
    console.log(`\n[${i + 1}/${steps.length}] ${step.title}\n  > ${step.command}`);
    // The commands are fixed strings in this file (shown to the person first), never outside input.
    const result = spawnSync(step.command, { stdio: 'inherit', shell: true }); // nosemgrep
    if (result.status !== 0) {
      console.log(`\nThat step failed. Try it by hand: ${step.command}`);
      console.log('Common causes and fixes: docs/troubleshooting.md');
      process.exit(result.status ?? 1);
    }
  });
  console.log(
    '\nAll green. Next: docs/setup/local.md (every suite and report), or the learning path in docs/learning/.',
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
