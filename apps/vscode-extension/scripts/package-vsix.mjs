#!/usr/bin/env node
// Packs the compiled extension into a .vsix (a zip in the layout VS Code installs), without vsce:
// vsce brings a dependency under a licence outside this repository's allow-list (@vscode/vsce-sign),
// and the extension needs none of what it adds (publishing, signing). VS Code's own
// `code --install-extension` reads the result, and the integration tests install it that way.
//
//   node scripts/package-vsix.mjs [--out dist/aiqa-vscode-0.1.0.vsix]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

/** The package.json VS Code reads: what runs the extension, without the workspace's build details. */
export function shippedManifest(m) {
  const shipped = { ...m };
  for (const key of ['devDependencies', 'scripts', 'private']) delete shipped[key];
  return shipped;
}

/** Byte order of names: the same on every machine, unlike a locale compare. */
const byName = (a, b) => (a < b ? -1 : Number(a > b));

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.codePointAt(0)};`);

export function vsixManifest(m) {
  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(m.name)}" Version="${xml(m.version)}" Publisher="${xml(m.publisher)}" />
    <DisplayName>${xml(m.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(m.description)}</Description>
    <Tags></Tags>
    <Categories>${xml((m.categories ?? []).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(m.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${xml(m.repository.url)}" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

const CONTENT_TYPES = {
  '.json': 'application/json',
  '.js': 'application/javascript',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.vsixmanifest': 'text/xml',
};

export function contentTypes(paths) {
  const exts = [...new Set(paths.map((p) => path.extname(p)))].filter((e) => CONTENT_TYPES[e]).sort(byName);
  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${exts
    .map((e) => `<Default Extension="${e}" ContentType="${CONTENT_TYPES[e]}" />`)
    .join('')}</Types>
`;
}

/** A zip of the files, deflated, with a fixed date so the same input gives the same bytes. */
export function zip(files) {
  const DOS_TIME = 0; // 00:00:00
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // 1 Jan 2026
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(8, 8); // deflate
    header.writeUInt16LE(DOS_TIME, 10);
    header.writeUInt16LE(DOS_DATE, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(deflated.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28);
    locals.push(header, nameBytes, deflated);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(deflated.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += header.length + nameBytes.length + deflated.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

function compiled(dir, prefix = '') {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? compiled(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
    )
    .filter((f) => f.endsWith('.js'));
}

export function vsixFiles(root = ROOT, m = manifest) {
  const out = path.join(root, 'out', 'src');
  if (!fs.existsSync(out)) throw new Error('No compiled extension in out/src: run `pnpm build` first.');
  const extension = [
    { name: 'extension/package.json', data: Buffer.from(`${JSON.stringify(shippedManifest(m), null, 2)}\n`) },
    { name: 'extension/README.md', data: fs.readFileSync(path.join(root, 'README.md')) },
    { name: 'extension/LICENSE.txt', data: fs.readFileSync(path.join(root, '..', '..', 'LICENSE')) },
    ...compiled(out)
      .sort(byName)
      .map((f) => ({ name: `extension/out/src/${f}`, data: fs.readFileSync(path.join(out, f)) })),
  ];
  const names = ['extension.vsixmanifest', ...extension.map((f) => f.name)];
  return [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes(names)) },
    { name: 'extension.vsixmanifest', data: Buffer.from(vsixManifest(m)) },
    ...extension,
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const i = process.argv.indexOf('--out');
  const target = path.resolve(
    i > 0 ? process.argv[i + 1] : path.join(ROOT, 'dist', `${manifest.name}-${manifest.version}.vsix`),
  );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const files = vsixFiles();
  fs.writeFileSync(target, zip(files));
  console.log(`${path.relative(process.cwd(), target)}: ${files.length} files`);
}
