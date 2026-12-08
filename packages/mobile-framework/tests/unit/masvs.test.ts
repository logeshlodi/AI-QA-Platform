import { describe, expect, it } from 'vitest';
import {
  compareWithBaseline,
  formatScan,
  masvsGroups,
  parseBaseline,
  parseScorecard,
  scanWithMobsf,
} from '../../src/masvs';

// The shapes here are MobSF's REST answers, cut down to the fields the scan reads.
const card = parseScorecard({
  security_score: 42,
  high: [
    {
      title: 'App can be installed on a vulnerable Android version',
      description: '...',
      section: 'manifest',
    },
    { title: 'Debug enabled for App', section: 'manifest' },
  ],
  warning: [{ title: 'Clear text traffic is enabled' }],
  info: [],
  secure: [{ title: 'This application has no privacy trackers' }],
});

describe('the MASVS scan', () => {
  it('reads the scorecard, and missing groups are empty rather than an error', () => {
    expect(card.high).toHaveLength(2);
    expect(parseScorecard({ high: [] }).warning).toEqual([]);
    expect(() => parseScorecard({ high: 'none' })).toThrow(/expected shape/);
  });

  it('fails only on high findings the baseline does not know, and names the ones gone', () => {
    const baseline = parseBaseline({
      app: 'demo',
      version: '2.2.0',
      high: ['debug enabled  for app', 'Insecure random number generator'],
    });
    expect(compareWithBaseline(card.high, baseline)).toEqual({
      added: ['App can be installed on a vulnerable Android version'],
      gone: ['Insecure random number generator'],
      known: ['Debug enabled for App'],
    });
  });

  it('groups code findings by MASVS area, skipping rules without an id', () => {
    const report = {
      code_analysis: {
        findings: {
          android_logging: { metadata: { masvs: 'MSTG-STORAGE-3' } },
          android_sql: { metadata: { masvs: 'MASVS-CODE-4' } },
          android_prefs: { metadata: { masvs: 'mstg-storage-14' } },
          no_id: { metadata: {} },
        },
      },
    };
    expect(masvsGroups(report)).toEqual({ STORAGE: 2, CODE: 1 });
    expect(masvsGroups(undefined)).toEqual({});
  });

  it('says FAIL with the new finding, or ok with the count known', () => {
    const fail = formatScan(card, { added: ['X'], gone: [], known: [] }, {});
    expect(fail).toContain('NEW high: X');
    expect(fail).toMatch(/FAIL: 1 high/);
    expect(formatScan(card, { added: [], gone: [], known: ['a', 'b'] }, { CODE: 1 })).toMatch(
      /ok: no high finding beyond the 2 known/,
    );
  });

  it('uploads, scans, then reads the scorecard and the report with the key in the header', async () => {
    const paths: string[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      paths.push(path);
      expect((init.headers as Record<string, string>).Authorization).toBe('k');
      const body = path.endsWith('upload') ? { hash: 'h1' } : path.endsWith('scorecard') ? { high: [] } : {};
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await scanWithMobsf(
      'http://127.0.0.1:8010',
      'k',
      { name: 'a.apk', bytes: new Uint8Array([1]) },
      fetchImpl,
    );
    expect(paths).toEqual(['/api/v1/upload', '/api/v1/scan', '/api/v1/scorecard', '/api/v1/report_json']);
    expect(result.scorecard.high).toEqual([]);
  });

  it('an error from MobSF names the call and the status', async () => {
    const fetchImpl = (async () => new Response('bad key', { status: 401 })) as unknown as typeof fetch;
    await expect(
      scanWithMobsf('http://x', 'k', { name: 'a.apk', bytes: new Uint8Array([1]) }, fetchImpl),
    ).rejects.toThrow('MobSF /api/v1/upload → 401: bad key');
  });
});
