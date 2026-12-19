import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { runTests } from '@vscode/test-electron';

/**
 * Runs the integration suite in a real VS Code (downloaded by @vscode/test-electron, cached in
 * .vscode-test), with the extension loaded from the unpacked .vsix, so what is tested is what ships.
 * AIQA_VSCODE_VERSION picks the VS Code version: stable by default, or the oldest one supported.
 */
const ROOT = path.resolve(__dirname, '..', '..', '..');

/** The entries of a zip, inflated: enough to unpack our own .vsix. */
function unzip(file: string): { name: string; data: Buffer }[] {
  const buf = fs.readFileSync(file);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    entries.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : raw });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
  };
  const vsix = path.join(ROOT, 'dist', `${manifest.name}-${manifest.version}.vsix`);
  if (!fs.existsSync(vsix)) throw new Error(`${vsix} is missing: run \`pnpm package\` first.`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aiqa-vscode-'));
  const unpacked = path.join(work, 'vsix');
  for (const { name, data } of unzip(vsix)) {
    if (!name.startsWith('extension/')) continue;
    const target = path.join(unpacked, ...name.slice('extension/'.length).split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  // A copy, since the heal test edits a page object.
  const workspace = path.join(work, 'workspace');
  fs.cpSync(path.join(ROOT, 'test', 'fixtures', 'workspace'), workspace, { recursive: true });
  // The commands' settings are machine-scoped, so they go in the user settings, not the workspace's.
  const userData = path.join(work, 'user-data');
  fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
  fs.writeFileSync(
    path.join(userData, 'User', 'settings.json'),
    JSON.stringify({
      'aiqa.mcp.command': process.execPath,
      'aiqa.mcp.args': [path.join(ROOT, 'test', 'fixtures', 'fake-mcp.mjs')],
    }),
  );
  await runTests({
    version: process.env.AIQA_VSCODE_VERSION || 'stable',
    extensionDevelopmentPath: unpacked,
    extensionTestsPath: path.join(ROOT, 'out', 'test', 'integration', 'suite', 'index.js'),
    launchArgs: [
      workspace,
      '--disable-extensions',
      '--disable-workspace-trust',
      `--user-data-dir=${userData}`,
    ],
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
