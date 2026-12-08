import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/profiles';

// The "every type of performance test" pipelines list the load profiles by hand (a GitHub matrix and
// a Jenkins loop). A profile added to profiles.ts and not to them would silently never run there.
const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const CAPACITY = ['breakpoint', 'soak'];
// Cluster-only profiles (browser) run through `pnpm k8s:test load <name>` in a job or stage of their own.
const CLUSTER = PROFILES.filter((p) => p.clusterOnly).map((p) => p.name);
const expected = PROFILES.map((p) => p.name).filter((n) => !CAPACITY.includes(n) && !CLUSTER.includes(n));
const listed = (text: string) =>
  [...text.matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]).filter((n) => PROFILES.some((p) => p.name === n));

describe('the all-performance pipelines run every load profile', () => {
  it('has a cluster-only profile to route (browser)', () => expect(CLUSTER).toEqual(['browser']));
  it('GitHub Actions: every profile its own runner at once, browser in kind, then the capacity note', () => {
    const workflow = read('.github/workflows/performance.yml');
    const matrix = /profile:\s*\[([^\]]*)\]/.exec(workflow)?.[1] ?? '';
    const local = PROFILES.map((p) => p.name).filter((n) => !CLUSTER.includes(n));
    expect(
      matrix
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .sort(),
    ).toEqual([...local].sort());
    for (const p of CLUSTER) expect(workflow).toContain(`pnpm k8s:test load ${p}`);
    expect(workflow).toContain('pnpm perf:capacity --results');
  });

  it('Jenkins: the profile loop, then breakpoint and soak', () => {
    const jenkinsfile = read('infrastructure/jenkins/Jenkinsfile.performance');
    const list = /def LOAD_PROFILES = \[([^\]]*)\]/.exec(jenkinsfile)?.[1] ?? '';
    expect([...listed(list)].sort()).toEqual([...expected].sort()); // Jenkins orders them for one machine
    for (const p of CAPACITY) expect(jenkinsfile).toContain(`perf:load ${p}`);
    for (const p of CLUSTER) expect(jenkinsfile).toContain(`k8s:test load ${p}`);
  });
});
