// Unit tests for converting the HTML Azure Boards keeps to plain text and back.
import { describe, expect, it } from 'vitest';
import { escapeHtml, htmlToText, textToHtml } from '../src';

describe('htmlToText', () => {
  it('reads the HTML Azure Boards keeps: divs, line breaks, lists, entities', () => {
    expect(
      htmlToText(
        '<div>First&nbsp;line<br>second &amp; last</div><h2>Steps</h2><ol><li><div>Open</div></li><li>Click<ul><li>twice</li></ul></li></ol>',
      ),
    ).toBe('First line\nsecond & last\n\n## Steps\n\n1. Open\n2. Click\n  - twice');
  });

  it('drops scripts, styles and comments, and decodes an entity only once', () => {
    expect(
      htmlToText('<style>p{}</style><p>a &amp;lt;b&amp;gt; c</p><!-- note --><script>alert(1)</script>'),
    ).toBe('a &lt;b&gt; c');
  });

  it('keeps table cells apart and reads nothing as empty', () => {
    expect(htmlToText('<table><tr><td>Browser</td><td>Chrome</td></tr></table>')).toBe('Browser | Chrome');
    expect(htmlToText(undefined)).toBe('');
    expect(htmlToText('')).toBe('');
  });
});

describe('textToHtml', () => {
  it('writes headings, lists and paragraphs, escaping everything else', () => {
    expect(textToHtml('Badge <b>stuck</b>\nat 0\n\n## Steps\n\n1. Open\n2. Click\n\n- a\n- b')).toBe(
      '<p>Badge &#60;b&#62;stuck&#60;/b&#62;<br>at 0</p><h2>Steps</h2><ol><li>Open</li><li>Click</li></ol><ul><li>a</li><li>b</li></ul>',
    );
  });

  it('comes back as the same text', () => {
    const text =
      'A bug & a fix\n\n## Steps to reproduce\n\n1. Open the cart\n2. Add an item\n\n## Expected\n\nThe badge shows 1';
    expect(htmlToText(textToHtml(text))).toBe(text);
  });

  it('cannot add a link or a script', () => {
    const html = textToHtml('<a href="https://example.com">x</a><script>alert(1)</script>');
    expect(html).not.toMatch(/<a |<script/);
    expect(escapeHtml(`"'`)).toBe('&#34;&#39;');
  });
});
