// Checks the packaged .vsix: a reproducible zip, the manifest VS Code reads, and no command a
// workspace setting can set.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { contentTypes, shippedManifest, vsixManifest, zip } from '../../scripts/package-vsix.mjs';

const manifest = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

/** Reads a zip back the way an unzipper does: central directory first, then each local entry. */
function entries(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const out: { name: string; data: Buffer; crc: number }[] = [];
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26);
    out.push({
      name: buf.toString('utf8', at + 46, at + 46 + nameLength),
      data: zlib.inflateRawSync(buf.subarray(start, start + buf.readUInt32LE(at + 20))),
      crc: buf.readUInt32LE(at + 16),
    });
    at += 46 + nameLength;
  }
  return out;
}

describe('the .vsix', () => {
  it('is a zip whose entries read back as written, the same bytes every time', () => {
    const files = [
      { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
      { name: 'extension/package.json', data: Buffer.from('{"name":"x"}'.repeat(50)) },
    ];
    const a = zip(files) as Buffer;
    expect(Buffer.compare(a, zip(files))).toBe(0);
    const back = entries(a);
    expect(back.map((e) => e.name)).toEqual(files.map((f) => f.name));
    back.forEach((e, i) => {
      expect(e.data.equals(files[i]!.data)).toBe(true);
      expect(e.crc).toBe(zlib.crc32(files[i]!.data));
    });
  });

  it('ships the manifest VS Code reads, without the workspace build details', () => {
    const shipped = shippedManifest(manifest);
    expect(shipped).not.toHaveProperty('devDependencies');
    expect(shipped).not.toHaveProperty('scripts');
    expect(shipped.main).toBe('./out/src/extension.js');
    expect(shipped.capabilities.untrustedWorkspaces.supported).toBe(false);
    const xml = vsixManifest(manifest) as string;
    expect(xml).toContain('Id="aiqa-vscode" Version="0.1.0" Publisher="logeshlodi"');
    expect(xml).toContain('Value="^1.100.0"');
    expect(
      contentTypes(['extension.vsixmanifest', 'extension/package.json', 'extension/out/src/a.js']),
    ).toContain('Extension=".js"');
  });

  it('runs no command a workspace settings file can set', () => {
    for (const key of ['aiqa.mcp.command', 'aiqa.mcp.args', 'aiqa.test.command'])
      expect(manifest.contributes.configuration.properties[key].scope).toBe('machine');
  });
});
