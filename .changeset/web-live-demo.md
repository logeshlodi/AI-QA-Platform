---
'@aiqa/web': minor
---

A live demo of the web app: `pnpm --filter @aiqa/web demo:build` renders every page from the fixed
fixture set as a read-only viewer and saves it as plain HTML, with scripts taken out, a banner on top
and forms made inert, for the docs site to publish at `/demo/`. `next.config.ts` reads `basePath` from
`NEXT_BASE_PATH`; with it unset the app is served at the root as before.
