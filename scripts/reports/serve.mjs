#!/usr/bin/env node
// pnpm report:serve: serves the report hub (reports/hub) on http://localhost:9323 and opens it.
// Allure 3 loads its data with fetch, which browsers refuse for file:// pages, so open it through here.
//   node scripts/reports/serve.mjs [folder] [--port 9323] [--no-open]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const portAt = args.indexOf('--port');
const port = portAt >= 0 ? Number(args[portAt + 1]) : 9323;
const dir = path.resolve(
  ROOT,
  args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--port') ?? 'reports/hub',
);
if (!fs.existsSync(path.join(dir, 'index.html'))) {
  console.error(
    `report:serve: no index.html in ${path.relative(ROOT, dir)}. Run pnpm report:allure and pnpm report:hub first.`,
  );
  process.exit(1);
}
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
};
http
  .createServer((req, res) => {
    let url;
    try {
      url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    } catch {
      return void res.writeHead(400).end();
    }
    // Only files inside the folder (resolved, so ".." cannot climb out), and only to this machine
    // (the server listens on 127.0.0.1).
    let file = path.resolve(dir, `.${path.posix.normalize(`/${url}`)}`);
    if (file !== dir && !file.startsWith(dir + path.sep)) return void res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return void res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}/`;
    console.log(`report:serve: ${url} (Ctrl+C to stop)`);
    if (!args.includes('--no-open')) {
      const opener =
        process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '', url]]
          : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
      spawn(opener[0], opener[1], { stdio: 'ignore', detached: true })
        .on('error', () => {})
        .unref();
    }
  });
