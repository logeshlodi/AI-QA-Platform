import { describe, expect, it } from 'vitest';
import { FakeProvider } from '@aiqa/ai-engine';
import {
  AttributeStrategy,
  defaultStrategies,
  LlmStrategy,
  RoleNameStrategy,
  TestIdStrategy,
  TextStrategy,
} from '../src';
import { element, fingerprint } from './helpers';

// Each strategy on its own, at the edges of what it proposes. Mutation testing (pnpm test:mutation)
// showed the engine tests reach every strategy without pinning these: a strategy that proposed
// every element, or none, still passed through the engine's scoring.

const a = element({ testId: 'pay', role: 'button', accessibleName: 'Pay now', text: 'Pay now' });
const b = element({ testId: 'cancel', role: 'link', accessibleName: 'Cancel order', text: 'Cancel order' });

describe('the rule strategies', () => {
  it('are, in order, test id, role and name, text, attributes', () => {
    expect(defaultStrategies().map((s) => s.name)).toEqual(['testId', 'role', 'text', 'attributes']);
  });

  it('test id: the elements with the same test id, and none when the fingerprint has none', () => {
    const s = new TestIdStrategy();
    expect(s.propose({ fingerprint: fingerprint({ testId: 'pay' }), elements: [a, b] })).toEqual([a]);
    expect(s.propose({ fingerprint: fingerprint({ testId: '' }), elements: [a, element()] })).toEqual([]);
  });

  it('role and name: the same role and a name at least 80% alike; nothing without either', () => {
    const s = new RoleNameStrategy();
    const fp = (role: string, accessibleName: string) => fingerprint({ role, accessibleName });
    expect(s.propose({ fingerprint: fp('button', 'Pay now'), elements: [a, b] })).toEqual([a]);
    expect(s.propose({ fingerprint: fp('link', 'Pay now'), elements: [a, b] })).toEqual([]); // name alike, role not
    expect(s.propose({ fingerprint: fp('button', 'Cancel order'), elements: [a, b] })).toEqual([]); // role alike, name not
    expect(s.propose({ fingerprint: fp('', 'Pay now'), elements: [a] })).toEqual([]);
    expect(s.propose({ fingerprint: fp('button', ''), elements: [a] })).toEqual([]);
  });

  it('text: text at least 80% alike, and nothing when the fingerprint has no text', () => {
    const s = new TextStrategy();
    expect(s.propose({ fingerprint: fingerprint({ text: 'Pay now!' }), elements: [a, b] })).toEqual([a]);
    expect(s.propose({ fingerprint: fingerprint({ text: 'Something else' }), elements: [a, b] })).toEqual([]);
    expect(s.propose({ fingerprint: fingerprint({ text: '' }), elements: [element({ text: '' })] })).toEqual(
      [],
    );
  });

  describe('attributes', () => {
    const s = new AttributeStrategy();
    const fp = fingerprint({ tag: 'button', attributes: { class: 'btn btn-primary  large' } });

    it('needs the same tag', () => {
      const div = element({ tag: 'div', attributes: { class: 'btn btn-primary large' } });
      expect(s.propose({ fingerprint: fp, elements: [div] })).toEqual([]);
    });

    it('takes a matching name attribute on its own', () => {
      const named = element({ attributes: { name: 'pay' } });
      const other = element({ attributes: { name: 'cancel' } });
      const byName = fingerprint({ tag: 'button', attributes: { name: 'pay' } });
      expect(s.propose({ fingerprint: byName, elements: [named, other] })).toEqual([named]);
    });

    it('takes half or more of the classes, rounded up, and no fewer', () => {
      // Wanted: btn, btn-primary, large (3): two are needed.
      const two = element({ attributes: { class: 'large  btn other' } });
      const one = element({ attributes: { class: 'btn other' } });
      expect(s.propose({ fingerprint: fp, elements: [two, one] })).toEqual([two]);
    });

    it('proposes nothing by class when the fingerprint has no class', () => {
      const plain = fingerprint({ tag: 'button', attributes: {} });
      expect(
        s.propose({ fingerprint: plain, elements: [element({ attributes: { class: 'btn' } })] }),
      ).toEqual([]);
    });
  });
});

describe('the model strategy', () => {
  it('asks only when there are elements and the model is up, and returns the one it picks', async () => {
    const provider = new FakeProvider(['{"index":1}']);
    const picked = await new LlmStrategy(provider).propose({ fingerprint: fingerprint(), elements: [a, b] });
    expect(picked).toEqual([b]);
    expect(provider.calls).toHaveLength(1);

    const idle = new FakeProvider(['{"index":0}']);
    expect(await new LlmStrategy(idle).propose({ fingerprint: fingerprint(), elements: [] })).toEqual([]);
    const down = new FakeProvider(['{"index":0}'], false);
    expect(await new LlmStrategy(down).propose({ fingerprint: fingerprint(), elements: [a] })).toEqual([]);
    expect(idle.calls.length + down.calls.length).toBe(0);
  });

  it('shows the model at most its shortlist, and refuses a pick outside it', async () => {
    const many = Array.from({ length: 5 }, (_, i) => element({ testId: `e${i}` }));
    const provider = new FakeProvider(['{"index":3}']);
    expect(
      await new LlmStrategy(provider, 3).propose({ fingerprint: fingerprint(), elements: many }),
    ).toEqual([]);
    const prompt = JSON.stringify(provider.calls[0]);
    expect(prompt).toContain('e2');
    expect(prompt).not.toContain('e3');
  });

  it('describes each element to the model by its role, name, text, test id, classes, path and context', async () => {
    const provider = new FakeProvider(['{"index":0}']);
    const rich = element({
      tag: 'a',
      role: '',
      accessibleName: 'Home',
      text: 'Go home',
      testId: 'home',
      attributes: { class: 'nav' },
      ancestorPath: 'body>nav>a',
      context: 'Main menu',
    });
    await new LlmStrategy(provider).propose({ fingerprint: fingerprint(), elements: [rich] });
    const prompt = JSON.stringify(provider.calls[0]);
    for (const part of [
      '<a> role=-',
      'name=\\"Home\\"',
      'text=\\"Go home\\"',
      'testId=\\"home\\"',
      'class=\\"nav\\"',
      'path=body>nav>a',
      'near=\\"Main menu\\"',
    ])
      expect(prompt, part).toContain(part);
  });
});
