import type { TestInfo } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { horizontalScroll, smallTargets } from '../src/analyse';
import { recordFindings } from '../src/report';

/** The two parts of TestInfo the recorder uses. */
function fakeTestInfo() {
  const attachments: { name: string; body: string }[] = [];
  const info = {
    annotations: [] as { type: string; description?: string }[],
    attach: async (name: string, o: { body: string }) => void attachments.push({ name, body: o.body }),
  };
  return { info: info as unknown as TestInfo, attachments, annotations: info.annotations };
}

const scroll = horizontalScroll('responsive-360', 400, 360, ['div.wide (right edge 400 px)']);
const target = smallTargets('responsive-360', [
  { target: 'a "Runs"', x: 0, y: 0, width: 50, height: 30, index: 0, parent: -1, interactive: true },
]);

describe('recording findings on a test', () => {
  it('returns only the new findings, notes the known ones and the fixed ones', async () => {
    const { info, attachments, annotations } = fakeTestInfo();
    const known = {
      [target[0]!.key]: 'reviewed',
      'responsive-360:no-overlap:gone': 'fixed since',
      'keyboard:x:y': 'other check',
    };
    const message = await recordFindings(info, [...scroll, ...target], known, ['responsive-360']);
    expect(message).toBe(
      'no-sideways-scroll page: page is 400 px wide in a 360 px viewport; past the edge: div.wide (right edge 400 px)',
    );
    expect(annotations).toEqual([
      { type: 'ux-known', description: `${target[0]!.key}: reviewed` },
      { type: 'ux-fixed', description: 'responsive-360:no-overlap:gone' },
    ]);
    const body = JSON.parse(attachments[0]!.body) as { ran: string[]; new: string[]; known: string[] };
    expect(attachments[0]!.name).toBe('ux-findings');
    expect(body).toMatchObject({ ran: ['responsive-360'], new: [scroll[0]!.key], known: [target[0]!.key] });
  });

  it('passes with nothing found, and takes the checks that ran from the findings by default', async () => {
    const { info, attachments } = fakeTestInfo();
    expect(await recordFindings(info, [])).toBe('');
    expect(await recordFindings(info, target)).toContain('touch-target');
    expect(JSON.parse(attachments[1]!.body)).toMatchObject({ ran: ['responsive-360'] });
  });
});
