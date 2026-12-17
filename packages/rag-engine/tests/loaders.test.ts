// The loaders for PDF, Word and HTML (Sprint A5), and the "library" source that uses them: each
// format becomes Markdown with headings, its chunks carry no line numbers, and a file the loader
// cannot read is skipped with a reason instead of stopping the index.
//
// The PDF and Word files are built in memory by @aiqa/doc-compare's test builders, so each test
// shows the text it expects instead of hiding it in a binary fixture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chunkDocument,
  collectDocuments,
  dropComments,
  stripTags,
  dropElements,
  htmlToMarkdown,
  loadAsMarkdown,
  loadedFormatOf,
  readFileDocuments,
  sourceFor,
  type SkippedFile,
} from '@aiqa/rag-engine';
import { pdf, word } from '../../doc-compare/tests/builders';

describe('htmlToMarkdown', () => {
  it('keeps headings, paragraphs, lists, table rows and code, and drops what a reader never reads', () => {
    const html = `<!doctype html><html><head><title>Ignored title</title><style>p{color:red}</style></head>
      <body><nav><a href="/">Home</a></nav>
      <h1>Payments API</h1><p>Send a <b>pain.001</b> &amp; wait for&nbsp;the reply.</p>
      <h2>Errors</h2><ul><li>400: the XML fails the schema</li><li>409: a duplicate message id</li></ul>
      <table><tr><th>Code</th><th>Meaning</th></tr><tr><td>AC01</td><td>Wrong account</td></tr></table>
      <pre><code>curl -X POST /payments
  -d @pain.xml</code></pre>
      <script>alert('no')</script><!-- a comment --></body></html>`;
    expect(htmlToMarkdown(html)).toBe(
      [
        '# Payments API',
        'Send a pain.001 & wait for the reply.',
        '## Errors',
        '- 400: the XML fails the schema',
        '- 409: a duplicate message id',
        'Code | Meaning',
        'AC01 | Wrong account',
        '```\ncurl -X POST /payments\n  -d @pain.xml\n```',
      ].join('\n\n'),
    );
  });

  it("uses the page's title as the H1 when the page has none, and decodes numeric entities", () => {
    expect(htmlToMarkdown('<title>Help &#8211; Login</title><p>Use &#x2192; then Enter</p>')).toBe(
      '# Help – Login\n\nUse → then Enter',
    );
  });

  it('cannot be tricked into keeping a tag by splitting it', () => {
    expect(htmlToMarkdown('<p>a <scr<b>ipt>x</p>')).toBe('a iptx');
  });

  it('strips tags in one pass, stray brackets too, and stays fast on a page of unclosed tags', () => {
    expect(stripTags('<b>bold</b> 1 < 2 and 3 > 2')).toBe('bold 1  2');
    expect(stripTags('x <i>y')).toBe('x y');
    const started = performance.now();
    expect(stripTags('ok' + '<'.repeat(200_000))).toBe('ok');
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('drops comments and hidden elements in one pass, unclosed ones to the end of the page', () => {
    expect(dropComments('a<!-- x -->b<!-- y')).toBe('ab');
    expect(dropElements('a<SCRIPT src=x>1</script >b<header>h</header><nav>n', ['script', 'nav'])).toBe(
      'ab<header>h</header>',
    );
    // A page of nothing but unclosed comment openers is read in linear time, not hung on.
    const started = performance.now();
    expect(htmlToMarkdown('<p>ok</p>' + '<!--'.repeat(200_000))).toBe('ok');
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('PDF and Word loaders', () => {
  it('turns a PDF into its title and one section per page', async () => {
    const bytes = await pdf({
      title: 'Card scheme guide',
      pages: [
        ['Authorisation', 'MTI 0100 asks for approval'],
        ['Reversal', 'MTI 0400 undoes it'],
      ],
    });
    expect(await loadAsMarkdown('pdf', bytes, 'guide.pdf')).toBe(
      [
        '# Card scheme guide',
        '## Page 1\n\nAuthorisation\nMTI 0100 asks for approval',
        '## Page 2\n\nReversal\nMTI 0400 undoes it',
      ].join('\n\n'),
    );
  });

  it('names a PDF without a title after its file', async () => {
    const bytes = await pdf({ pages: [['Only page']] });
    expect(await loadAsMarkdown('pdf', bytes, 'notes.pdf')).toMatch(/^# notes\.pdf\n\n## Page 1/);
  });

  it('turns a Word document into Markdown by its styles', async () => {
    const bytes = await word([{ h1: 'Test strategy' }, { p: 'Risk first.' }, { li: 'Smoke on every merge' }]);
    expect(await loadAsMarkdown('docx', bytes, 'strategy.docx')).toBe(
      '# Test strategy\n\nRisk first.\n\n- Smoke on every merge',
    );
  });

  it('knows each format by its extension, in any case', () => {
    expect(['a.pdf', 'b.DOCX', 'c.html', 'd.htm', 'e.md'].map(loadedFormatOf)).toEqual([
      'pdf',
      'docx',
      'html',
      'html',
      undefined,
    ]);
  });
});

describe('the library source', () => {
  let root = '';
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const write = (rel: string, data: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), data);
  };

  it('takes PDF, Word, HTML and Markdown from docs/library only, as untrusted text', () => {
    expect(sourceFor('docs/library/vendor/api.pdf')?.name).toBe('library');
    expect(sourceFor('docs/library/strategy.docx')?.trust).toBe('untrusted');
    expect(sourceFor('docs/library/help.html')?.name).toBe('library');
    expect(sourceFor('docs/library/notes.md')?.name).toBe('library');
    expect(sourceFor('docs/library/sheet.xlsx')).toBeUndefined();
    // Outside the library the allow-list is as it was: a PDF in docs is not indexed.
    expect(sourceFor('docs/guide.pdf')).toBeUndefined();
    expect(sourceFor('docs/faq.md')?.name).toBe('docs');
  });

  it('reads each file through its loader, and chunks it without line numbers', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-lib-'));
    write('docs/faq.md', '# FAQ\n\nAsk here.');
    write('docs/library/guide.pdf', await pdf({ title: 'Guide', pages: [['Step one']] }));
    write('docs/library/help.html', '<h1>Help</h1><p>Press Enter.</p>');
    const docs = await readFileDocuments(root);
    expect(docs.map((d) => [d.path, d.source, d.kind, d.trust, d.from])).toEqual([
      ['docs/faq.md', 'docs', 'markdown', 'trusted', undefined],
      ['docs/library/guide.pdf', 'library', 'markdown', 'untrusted', 'pdf'],
      ['docs/library/help.html', 'library', 'markdown', 'untrusted', 'html'],
    ]);
    const pdfChunks = chunkDocument(docs[1]!);
    expect(pdfChunks.find((c) => c.text.includes('Step one'))).toMatchObject({
      heading: 'Guide > Page 1',
      trust: 'untrusted',
    });
    expect(pdfChunks.every((c) => c.line === undefined)).toBe(true);
    // A Markdown file keeps its line numbers.
    expect(chunkDocument(docs[0]!)[0]?.line).toBe(1);
  });

  it('skips a file the loader cannot read, says why, and indexes the rest', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-lib-'));
    write('docs/library/broken.pdf', 'this is not a PDF');
    write('docs/library/ok.html', '<p>Fine</p>');
    const skipped: SkippedFile[] = [];
    const docs = await collectDocuments({
      root,
      runHistory: false,
      decisions: false,
      onSkip: (s) => skipped.push(s),
    });
    expect(docs.filter((d) => d.source === 'library').map((d) => d.path)).toEqual(['docs/library/ok.html']);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ path: 'docs/library/broken.pdf' });
    expect(skipped[0]?.reason).toMatch(/^the pdf loader could not read it: /);
  });
});
