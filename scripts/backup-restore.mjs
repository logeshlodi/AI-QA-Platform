#!/usr/bin/env node
// Backup, restore and failover for the Docker stack's databases (pnpm stack:backup-check).
//
//   1. Backup: with the order service stopped (so nothing writes mid-backup), take a fingerprint of
//      Postgres (row counts and a hash of every order and every product's stock) and of the MongoDB
//      audit trail, then dump both with their own tools (pg_dump, mongodump).
//   2. Restore: load each dump into a new, empty database beside the original and check that its
//      fingerprint, constraints and indexes are the original's.
//   3. Failover: start the service, restart Postgres and then MongoDB under it, and check that it
//      becomes ready again and still takes an order through to "confirmed", moving stock once.
//
// Runs on the host against a stack started by `pnpm stack:up` or left by `pnpm stack:test`; CI runs
// it in the data job after the suites, so the databases hold everything the suites wrote.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const COMPOSE = ['compose', '-f', 'infrastructure/docker/stack.compose.yml'];
const BASE_URL = process.env.ORDER_SERVICE_URL ?? 'http://localhost:8088'; // NOSONAR the local stack, plain HTTP by design
const RESTORED = 'shop_restored';

const docker = (...args) => execFileSync('docker', [...COMPOSE, ...args], { encoding: 'utf8' }).trim();
const psql = (db, sql) =>
  docker('exec', '-T', 'postgres', 'psql', '-U', 'aiqa', '-d', db, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql);
const mongosh = (js) => docker('exec', '-T', 'mongo', 'mongosh', '--quiet', '--eval', js);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
function check(what, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) {
    console.log(`     expected ${JSON.stringify(expected)}\n     got      ${JSON.stringify(actual)}`);
    failures.push(what);
  }
}

async function until(what, probe, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (await probe()) return;
    } catch {
      // Not up yet: a refused connection is what we are waiting out.
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await delay(1_000);
  }
}

/** Counts plus a hash of every order and every product's stock: equal fingerprints, equal data. */
const pgFingerprint = (db) =>
  psql(
    db,
    `SELECT (SELECT count(*) FROM orders) || ' orders, ' || (SELECT count(*) FROM order_lines) || ' lines, '
       || (SELECT count(*) FROM products) || ' products, '
       || md5(coalesce((SELECT string_agg(id::text || status || total_cents || coalesce(rejection_reason, ''), ',' ORDER BY id) FROM orders), ''))
       || ' ' || md5(coalesce((SELECT string_agg(sku || ':' || stock, ',' ORDER BY sku) FROM products), ''))`,
  );
// Sorted by the definition's text: a restore creates the tables in another order, so catalogue order
// differs. (ORDER BY 1 inside string_agg sorts by the constant 1, not by the first column.)
const pgConstraints = (db) =>
  psql(
    db,
    `SELECT string_agg(def, '; ' ORDER BY def)
       FROM (SELECT rel.relname || ' ' || pg_get_constraintdef(con.oid) AS def
       FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid JOIN pg_namespace ns ON ns.oid = rel.relnamespace
      WHERE ns.nspname = 'public') AS constraints`,
  );
const pgIndexes = (db) =>
  psql(
    db,
    `SELECT string_agg(indexname, ', ' ORDER BY indexname) FROM pg_indexes WHERE schemaname = 'public'`,
  );
const mongoFingerprint = (db) =>
  mongosh(
    `const c = db.getSiblingDB('${db}').order_audit;
     print(c.countDocuments() + ' audit lines, ' + c.countDocuments({ event: 'confirmed' }) + ' confirmed, indexes '
       + c.getIndexes().map((i) => i.name + (i.unique ? ' (unique)' : '')).sort().join(', '))`,
  );

async function placeOrder() {
  const sku = `FAILOVER-${randomUUID().slice(0, 8)}`;
  psql(
    'shop',
    `INSERT INTO products (sku, name, price_cents, stock) VALUES ('${sku}', 'Failover check', 500, 3)`,
  );
  const id = randomUUID();
  const response = await fetch(`${BASE_URL}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id,
      customerId: randomUUID(),
      currency: 'USD',
      totalCents: 1000,
      lines: [{ sku, quantity: 2, unitPriceCents: 500 }],
    }),
  });
  if (response.status !== 202) throw new Error(`POST /orders answered ${response.status}`);
  await until('the order to be confirmed', async () => {
    const order = await fetch(`${BASE_URL}/orders/${id}`);
    return order.ok && (await order.json()).status === 'confirmed';
  });
  return psql('shop', `SELECT stock FROM products WHERE sku = '${sku}'`);
}

const DUMP_DIR = '/var/backups/aiqa';

const ready = async () => (await fetch(`${BASE_URL}/readyz`)).ok;

// 1. Backup, with nothing writing. The dump files go to a folder of their own inside each database
// container, made here and readable only by root (docker exec runs as root in both images), rather
// than the world-writable /tmp. The Alpine Postgres image has no /var/backups, so it is created.
docker('up', '-d', '--wait', 'postgres', 'mongo');
for (const service of ['postgres', 'mongo'])
  docker('exec', '-T', service, 'mkdir', '-p', '-m', '700', DUMP_DIR);
docker('stop', 'order-service');
const pgBefore = pgFingerprint('shop');
const mongoBefore = mongoFingerprint('shop');
console.log(`Postgres: ${pgBefore}\nMongoDB:  ${mongoBefore}`);
docker('exec', '-T', 'postgres', 'pg_dump', '-U', 'aiqa', '-Fc', '-f', `${DUMP_DIR}/shop.dump`, 'shop');
docker(
  'exec',
  '-T',
  'mongo',
  'mongodump',
  '--quiet',
  '--db',
  'shop',
  '--gzip',
  `--archive=${DUMP_DIR}/shop.archive`,
);

// 2. Restore into new databases beside the originals.
psql('shop', `DROP DATABASE IF EXISTS ${RESTORED}`);
psql('shop', `CREATE DATABASE ${RESTORED}`);
docker(
  'exec',
  '-T',
  'postgres',
  'pg_restore',
  '-U',
  'aiqa',
  '--no-owner',
  '-d',
  RESTORED,
  `${DUMP_DIR}/shop.dump`,
);
check('Postgres restore has the same rows', pgBefore, pgFingerprint(RESTORED));
check('Postgres restore has the same constraints', pgConstraints('shop'), pgConstraints(RESTORED));
check('Postgres restore has the same indexes', pgIndexes('shop'), pgIndexes(RESTORED));
docker(
  'exec',
  '-T',
  'mongo',
  'mongorestore',
  '--quiet',
  '--gzip',
  `--archive=${DUMP_DIR}/shop.archive`,
  '--drop',
  '--nsFrom=shop.*',
  `--nsTo=${RESTORED}.*`,
);
check('MongoDB restore has the same audit trail and indexes', mongoBefore, mongoFingerprint(RESTORED));
check(
  'the originals did not change while backing up',
  [pgBefore, mongoBefore],
  [pgFingerprint('shop'), mongoFingerprint('shop')],
);
psql('shop', `DROP DATABASE ${RESTORED}`);
mongosh(`db.getSiblingDB('${RESTORED}').dropDatabase()`);

// 3. Failover: each database restarts under a running service.
docker('up', '-d', '--wait', 'order-service');
await until('the order service to be ready', ready);
for (const service of ['postgres', 'mongo']) {
  docker('restart', service);
  docker('up', '-d', '--wait', service); // back to healthy, not just started
  await until(`the order service to be ready after ${service} restarted`, ready);
  check(`after ${service} restarted, an order is confirmed and moves stock once`, '1', await placeOrder());
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log('\nBackup, restore and failover: all checks passed.');
