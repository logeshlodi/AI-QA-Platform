#!/usr/bin/env node
// The order service's Postman collection, run by Newman (Postman's command-line runner) in Docker
// against the local stack: the same journey a team that works in Postman would run by hand.
//
//   pnpm stack:up && pnpm test:newman
//
// Newman runs on the stack's Docker network and calls the services by name; Keycloak's issuer is
// fixed to localhost:8180 (KC_HOSTNAME), so its tokens are the ones the order service expects.
// Results: .aiqa/newman/newman-junit.xml (JUnit, for CI) and the run printed to the console.
// Exit code: Newman's (0 all passed, 1 a test failed), or 2 when Docker or the stack is not running.
import { chmodSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGE = 'postman/newman:6.1.3-alpine';
const NETWORK = process.env.NEWMAN_NETWORK ?? 'aiqa-stack_default';
const BASE_URL = process.env.NEWMAN_BASE_URL ?? 'http://order-service:8080'; // NOSONAR inside the stack's Docker network
const TOKEN_URL =
  process.env.NEWMAN_TOKEN_URL ?? 'http://keycloak:8080/realms/aiqa/protocol/openid-connect/token'; // NOSONAR inside the stack's Docker network
// These reach docker's command line: a network name and http(s) URLs, nothing else.
if (!/^[\w.-]+$/.test(NETWORK)) throw new Error(`NEWMAN_NETWORK "${NETWORK}" is not a Docker network name`);
for (const url of [BASE_URL, TOKEN_URL])
  if (!/^https?:\/\/[\w.-]+(:\d+)?(\/[\w./%-]*)?$/.test(url))
    throw new Error(`"${url}" is not a plain http(s) URL`);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const collections = path.join(root, 'packages', 'data-framework', 'postman');
const out = path.join(root, '.aiqa', 'newman');

const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', ...options });
if (docker(['info', '--format', '{{.ServerVersion}}']).status !== 0) {
  console.error('Docker is not running: start Docker Desktop (or the docker service) and run this again.');
  process.exit(2);
}
if (docker(['network', 'inspect', NETWORK]).status !== 0) {
  console.error(`Docker network ${NETWORK} not found: start the stack first with pnpm stack:up.`);
  process.exit(2);
}

mkdirSync(out, { recursive: true });
// Newman's image may run as another user; it needs to write its report into the mounted folder.
chmodSync(out, 0o777);

const run = docker(
  [
    'run',
    '--rm',
    '--network',
    NETWORK,
    '-v',
    `${collections}:/etc/newman:ro`,
    '-v',
    `${out}:/results:rw`,
    IMAGE,
    'run',
    'order-service.postman_collection.json',
    '--env-var',
    `baseUrl=${BASE_URL}`,
    '--env-var',
    `tokenUrl=${TOKEN_URL}`,
    // Spaces the requests, so the collection's re-reads of an order give Kafka time to decide it.
    '--delay-request',
    '250',
    '--reporters',
    'cli,junit',
    '--reporter-junit-export',
    '/results/newman-junit.xml',
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
);
process.exit(run.status ?? 1);
