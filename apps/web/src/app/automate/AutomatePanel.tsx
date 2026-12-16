'use client';
import { useActionState, useState } from 'react';
import type { PasteFormat, PasteResult } from '@/lib/automate';
import { readPastedTestCase } from './actions';

// Type-only imports from lib/automate: its values pull in the test case reader, which runs on the server.
const FORMAT_LABELS = {
  auto: 'Work it out from the text',
  plain: 'Manual steps',
  gherkin: 'Gherkin',
  csv: 'CSV sheet',
  testrail: 'TestRail export (CSV)',
  xray: 'Xray export (JSON or CSV)',
} satisfies Record<PasteFormat, string>;

/**
 * The paste box (Phase 11, Sprint A4): the person pastes a test case, the server reads it the way
 * `aiqa automate` would, and each case comes back step by step. Then the paste can be saved as a file
 * and taken on with one command on their own machine, where the generated spec is reviewed.
 */
export function AutomatePanel() {
  const [text, setText] = useState('');
  const [format, setFormat] = useState<PasteFormat>('auto');
  const [result, read, busy] = useActionState(readPastedTestCase, { state: 'idle' } as PasteResult);

  return (
    <section className="aiqa-card aiqa-automate" aria-labelledby="aiqa-automate-title">
      <h2 id="aiqa-automate-title">Paste a test case</h2>
      <form action={read} className="aiqa-automate__form">
        <label htmlFor="aiqa-automate-text">Test case</label>
        <textarea
          id="aiqa-automate-text"
          name="text"
          value={text}
          rows={12}
          maxLength={200_000}
          spellCheck={false}
          placeholder={
            'Title: Add a backpack to the cart\nSteps:\n1. Open the products page\n2. Click "Add to cart" -> the cart badge shows 1'
          }
          onChange={(e) => setText(e.target.value)}
        />
        <label htmlFor="aiqa-automate-format">Format</label>
        <select
          id="aiqa-automate-format"
          name="format"
          value={format}
          onChange={(e) => setFormat(e.target.value as PasteFormat)}
        >
          {Object.entries(FORMAT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={busy || !text.trim()}>
          {busy ? 'Reading…' : 'Read it back'}
        </button>
      </form>
      <div aria-live="polite" aria-busy={busy || undefined}>
        {result.state === 'error' ? (
          <p className="aiqa-chat__error" role="alert">
            {result.message}
          </p>
        ) : null}
        {result.state === 'read' ? <ReadBack result={result} text={text} /> : null}
      </div>
    </section>
  );
}

function ReadBack({ result, text }: { result: Extract<PasteResult, { state: 'read' }>; text: string }) {
  // The paste as a file, built in the browser: nothing is stored on the server.
  const download = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
  const more = result.total - result.cases.length;
  return (
    <div className="aiqa-automate__result">
      <h3>
        {result.total === 1 ? '1 test case read' : `${result.total} test cases read`}
        {more > 0 ? `, the first ${result.cases.length} shown` : ''}
      </h3>
      {result.cases.map((tc) => (
        <article key={tc.id} className="aiqa-automate__case" aria-labelledby={`aiqa-case-${tc.id}`}>
          <h4 id={`aiqa-case-${tc.id}`}>{tc.title}</h4>
          <dl className="aiqa-facts">
            <dt>Id</dt>
            <dd className="aiqa-mono">{tc.id}</dd>
            <dt>Read as</dt>
            <dd>{FORMAT_LABELS[tc.format === 'excel' ? 'csv' : tc.format]}</dd>
            {/* Shown as text, not a link: it is whatever was pasted. */}
            {tc.url ? (
              <>
                <dt>Page</dt>
                <dd className="aiqa-mono">{tc.url}</dd>
              </>
            ) : null}
            {tc.tags.length ? (
              <>
                <dt>Tags</dt>
                <dd>{tc.tags.join(', ')}</dd>
              </>
            ) : null}
          </dl>
          {tc.preconditions.length ? (
            <ul aria-label="Before the test">
              {tc.preconditions.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          ) : null}
          <ol aria-label="Steps">
            {tc.steps.map((s) => (
              <li key={s.n} value={s.n}>
                {s.action}
                {s.data ? <span className="aiqa-automate__detail">Data: {s.data}</span> : null}
                {s.expected.map((e, i) => (
                  <span key={i} className="aiqa-automate__detail">
                    Expect: {e}
                  </span>
                ))}
              </li>
            ))}
          </ol>
          {tc.expected.length ? (
            <ul aria-label="Expected at the end">
              {tc.expected.map((e, i) => (
                <li key={i}>Expect: {e}</li>
              ))}
            </ul>
          ) : null}
          {tc.notes.length ? (
            <ul aria-label="Check these" className="aiqa-automate__notes">
              {tc.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          ) : null}
        </article>
      ))}
      <h3>Generate the spec on your machine</h3>
      <p>
        <a href={download} download={result.fileName}>
          Save the paste as {result.fileName}
        </a>{' '}
        in the repository&apos;s <span className="aiqa-mono">.aiqa/testcases/</span> folder, then run:
      </p>
      <pre className="aiqa-mono">{result.command}</pre>
      <p className="aiqa-chat__note">
        It writes the spec, runs it with a trace, reviews and scores it, and leaves an evidence pack. Nothing
        reaches the repository until you run <span className="aiqa-mono">pnpm aiqa automate-approve</span>.
      </p>
    </div>
  );
}
