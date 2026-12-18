// `pnpm --filter @aiqa/integrations replay <folder> [port]`: serves a folder of recordings on
// 127.0.0.1, so an adapter can be tried by hand with its base URL pointed at it (for example
// JIRA_BASE_URL=http://127.0.0.1:4010). Every request is printed with the recording that answered.
import path from 'node:path';
import { loadRecordings, startReplay } from './replay';

const [dir, port] = process.argv.slice(2);
if (!dir) {
  console.error('Usage: replay <folder of recordings> [port]');
  process.exit(2);
}

const recordings = loadRecordings(path.resolve(dir));
void startReplay(recordings, port ? Number(port) : 4010).then((server) => {
  console.log(`${recordings.length} recordings from ${dir} at ${server.url} (Ctrl+C to stop)`);
  let seen = 0;
  setInterval(() => {
    for (const r of server.received.slice(seen)) {
      console.log(`${r.method} ${r.path} -> ${r.recording ?? '501, no recording'}`);
    }
    seen = server.received.length;
  }, 250);
});
