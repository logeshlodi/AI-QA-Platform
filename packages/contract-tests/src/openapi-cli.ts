import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { asyncApiBreaking, type AsyncApi } from './asyncapi-diff';
import { breakingChanges, type OpenApi } from './openapi-diff';

/**
 * pnpm contract:openapi <command>:
 *
 *   print                           the order service's OpenAPI document as JSON (for Prism, or to read)
 *   breaking --base <ref>           breaking changes to the HTTP API since <ref>; exits 1 if any
 *   asyncapi-breaking --base <ref>  breaking changes to the event payloads (JSON Schema backward and
 *                                   forward compatibility, by who reads each event; asyncapi-diff.ts)
 *   proto-breaking --base <ref>     breaking changes to the gRPC proto (buf breaking, WIRE_JSON rules)
 *
 * The document is built from the service's source, as the service builds it, with auth on (as in the
 * stack), so a route that starts to need a token counts as a change. For the base, the service's
 * src/ folder at <ref> is copied out of git into a temporary folder that borrows the service's
 * node_modules, and its document is built the same way.
 */

const ROOT = path.resolve(__dirname, '../../..');
const SERVICE = path.join(ROOT, 'apps/order-service');
const AUTH = {
  issuer: 'http://localhost:8180/realms/aiqa',
  audience: 'order-service',
  jwksUrl: 'http://localhost:8180/realms/aiqa/protocol/openid-connect/certs',
};

interface ApiModule {
  openApiDocument: (options: { auth?: typeof AUTH }) => OpenApi;
}
const documentFrom = async (serviceDir: string): Promise<OpenApi> =>
  ((await import(pathToFileURL(path.join(serviceDir, 'src/api.ts')).href)) as ApiModule).openApiDocument({
    auth: AUTH,
  });

interface AsyncApiModule {
  asyncApiDocument: () => AsyncApi;
}
const asyncApiFrom = async (serviceDir: string): Promise<AsyncApi> =>
  (
    (await import(pathToFileURL(path.join(serviceDir, 'src/asyncapi.ts')).href)) as AsyncApiModule
  ).asyncApiDocument();

/** The service's src/ and proto/ at `ref`, in a temporary folder that resolves packages from the real one. */
function checkout(ref: string): string {
  // A ref goes to git as one argument, never through a shell; refuse anything that is not a plain name.
  if (!/^[\w./-]+$/.test(ref)) throw new Error(`"${ref}" is not a git ref`);
  const dir = mkdtempSync(path.join(tmpdir(), 'aiqa-openapi-base-'));
  const archive = execFileSync('git', [
    '-C',
    ROOT,
    'archive',
    ref,
    'apps/order-service/src',
    'apps/order-service/proto',
  ]);
  execFileSync('tar', ['-x', '-C', dir], { input: archive });
  const service = path.join(dir, 'apps/order-service');
  symlinkSync(path.join(SERVICE, 'node_modules'), path.join(service, 'node_modules'), 'dir');
  return service;
}

async function main(argv: string[]): Promise<number> {
  const [command] = argv;
  if (command === 'print') {
    console.log(JSON.stringify(await documentFrom(SERVICE), null, 2));
    return 0;
  }
  if (command === 'breaking') {
    const at = argv.indexOf('--base');
    const ref = at >= 0 ? argv[at + 1] : undefined;
    if (!ref) throw new Error('Name the base: breaking --base <branch, tag or commit>');
    const baseService = checkout(ref);
    try {
      const changes = breakingChanges(await documentFrom(baseService), await documentFrom(SERVICE));
      if (changes.length === 0) {
        console.log(`No breaking changes to the order service's API since ${ref}.`);
        return 0;
      }
      console.error(`${changes.length} breaking change(s) to the order service's API since ${ref}:`);
      for (const change of changes) console.error(`  - ${change}`);
      console.error(
        'A client written against the old document could stop working. Keep the old behaviour, serve ' +
          "the change under a new version (/v2), or, if the break is agreed, label the pull request 'breaking-change'.",
      );
      return 1;
    } finally {
      rmSync(path.dirname(path.dirname(baseService)), { recursive: true, force: true });
    }
  }
  if (command === 'asyncapi-breaking' || command === 'proto-breaking') {
    const at = argv.indexOf('--base');
    const ref = at >= 0 ? argv[at + 1] : undefined;
    if (!ref) throw new Error(`Name the base: ${command} --base <branch, tag or commit>`);
    const baseService = checkout(ref);
    try {
      if (command === 'proto-breaking') {
        // buf compares the two folders with the rules in proto/buf.yaml; it prints each break itself.
        const buf = path.join(ROOT, 'packages/contract-tests/node_modules/.bin/buf');
        try {
          execFileSync(
            buf,
            ['breaking', path.join(SERVICE, 'proto'), '--against', path.join(baseService, 'proto')],
            {
              stdio: 'inherit',
            },
          );
        } catch {
          console.error(
            "The gRPC contract changed in a way an existing client could notice. Add a new field or method instead, or label the pull request 'breaking-change'.",
          );
          return 1;
        }
        console.log(`No breaking changes to the order service's gRPC contract since ${ref}.`);
        return 0;
      }
      const changes = asyncApiBreaking(await asyncApiFrom(baseService), await asyncApiFrom(SERVICE));
      if (changes.length === 0) {
        console.log(`No breaking changes to the order service's events since ${ref}.`);
        return 0;
      }
      console.error(`${changes.length} breaking change(s) to the order service's events since ${ref}:`);
      for (const change of changes) console.error(`  - ${change}`);
      console.error(
        'A producer or a reader written against the old schema could stop working. Publish the change as a ' +
          "new event version, or, if the break is agreed, label the pull request 'breaking-change'.",
      );
      return 1;
    } finally {
      rmSync(path.dirname(path.dirname(baseService)), { recursive: true, force: true });
    }
  }
  console.error(
    'Use: print | breaking --base <ref> | asyncapi-breaking --base <ref> | proto-breaking --base <ref>',
  );
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: Error) => {
    console.error(error.message);
    process.exit(1);
  },
);
