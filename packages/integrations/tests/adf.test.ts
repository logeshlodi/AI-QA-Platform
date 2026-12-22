// Unit tests for converting Atlassian Document Format to plain text and back.
import { describe, expect, it } from 'vitest';
import { adfToText, textToAdf, type AdfDoc } from '../src';

describe('adfToText', () => {
  it('keeps paragraphs, headings, lists and line breaks as plain text', () => {
    const doc: AdfDoc = {
      type: 'doc',
      version: 1,
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Steps' }] },
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Open the cart' }] }],
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Add an item' }] },
                {
                  type: 'bulletList',
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'any item will do' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Given a cart' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Then the badge shows 1', marks: [{ type: 'strong' }] },
          ],
        },
      ],
    };
    expect(adfToText(doc)).toBe(
      '## Steps\n\n1. Open the cart\n2. Add an item\n  - any item will do\n\nGiven a cart\nThen the badge shows 1',
    );
  });

  it('passes a plain string through, and reads nothing as empty', () => {
    expect(adfToText('already text')).toBe('already text');
    expect(adfToText(null)).toBe('');
    expect(adfToText(undefined)).toBe('');
  });
});

describe('textToAdf', () => {
  it('turns blank-line blocks into paragraphs, headings and lists', () => {
    const doc = textToAdf('Summary line\nsecond line\n\n## Steps\n\n1. Open\n2. Click\n\n- one\n- two');
    expect(doc.content.map((n) => n.type)).toEqual(['paragraph', 'heading', 'orderedList', 'bulletList']);
    expect(doc.content[0]?.content?.map((n) => n.type)).toEqual(['text', 'hardBreak', 'text']);
  });

  it('comes back as the same text', () => {
    const text =
      'A bug\n\n## Steps to reproduce\n\n1. Open the cart\n2. Add an item\n\n## Expected\n\nThe badge shows 1';
    expect(adfToText(textToAdf(text))).toBe(text);
  });

  it('leaves markup inside text alone, so nothing a page wrote becomes a link or a mention', () => {
    const doc = textToAdf('see [here](https://example.com) and @someone');
    expect(doc.content[0]?.content).toEqual([
      { type: 'text', text: 'see [here](https://example.com) and @someone' },
    ]);
  });
});
