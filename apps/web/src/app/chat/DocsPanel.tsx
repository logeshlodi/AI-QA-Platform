'use client';
import { useState } from 'react';
import { citationParts, type DocsAnswer } from '@/lib/docs-view';

/**
 * "Ask the docs" (Phase 10 R4): one question at a time, answered from the repository's own docs, ADRs,
 * guides and code, with every [n] linked to the source it came from. With no model it lists the
 * sources and says why; nothing here changes anything.
 */
export function DocsPanel() {
  const [question, setQuestion] = useState('');
  const [trustedOnly, setTrustedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DocsAnswer | undefined>();
  const [error, setError] = useState<string | undefined>();

  async function submit() {
    const q = question.trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch('/api/docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, trustedOnly }),
      });
      const body = (await response.json().catch(() => ({}))) as DocsAnswer & { error?: string };
      if (!response.ok) {
        setAnswer(undefined);
        setError(body.error ?? `HTTP ${response.status}`);
      } else setAnswer(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="aiqa-card aiqa-docs" aria-labelledby="aiqa-docs-title">
      <h2 id="aiqa-docs-title">Ask the docs</h2>
      <p className="aiqa-page-lede">
        Answers from the platform&apos;s own docs, ADRs, learning guides and code, with each claim linked to
        its source. Without a model you get the sources.
      </p>
      <form
        className="aiqa-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="aiqa-docs-question" className="aiqa-visually-hidden">
          Question for the docs
        </label>
        <textarea
          id="aiqa-docs-question"
          value={question}
          maxLength={500}
          rows={1}
          placeholder="e.g. Why is AI off by default?"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <button type="submit" disabled={busy || question.trim().length < 3}>
          {busy ? 'Searching…' : 'Ask the docs'}
        </button>
      </form>
      {/* A toggle button rather than a checkbox: it keeps the 44 px touch target the ux project asks for. */}
      <button
        type="button"
        className="aiqa-button--quiet aiqa-docs__option"
        aria-pressed={trustedOnly}
        onClick={() => setTrustedOnly((on) => !on)}
      >
        Leave out run errors and people&apos;s notes
      </button>
      <div aria-live="polite" aria-busy={busy || undefined}>
        {error ? (
          <p className="aiqa-chat__error" role="alert">
            {error}
          </p>
        ) : null}
        {answer ? <DocsResult answer={answer} /> : null}
      </div>
    </section>
  );
}

const HEADINGS: Record<DocsAnswer['state'], string> = {
  answer: 'Answer',
  'sources-only': 'Sources, without an answer',
  'not-in-docs': 'Not in the docs',
  off: 'Not available here',
};

function DocsResult({ answer }: { answer: DocsAnswer }) {
  return (
    <div className="aiqa-docs__result" data-state={answer.state}>
      <h3>{HEADINGS[answer.state]}</h3>
      {answer.text ? (
        <p className="aiqa-docs__answer">
          {citationParts(answer.text).map((part, i) =>
            'cite' in part ? (
              <a key={i} href={`#aiqa-docs-source-${part.cite}`} aria-label={`source ${part.cite}`}>
                [{part.cite}]
              </a>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </p>
      ) : null}
      {answer.reason ? <p className="aiqa-chat__note">Why: {answer.reason}.</p> : null}
      {answer.mode === 'keyword' && answer.state !== 'off' ? (
        <p className="aiqa-chat__note">Searched by keywords only.</p>
      ) : null}
      {answer.sources.length ? (
        <ol className="aiqa-docs__sources" aria-label="Sources">
          {answer.sources.map((s) => (
            <li key={s.n} id={`aiqa-docs-source-${s.n}`} value={s.n}>
              <span className="aiqa-mono">{s.label}</span>
              {s.trust === 'untrusted' ? <span className="aiqa-docs__untrusted"> untrusted</span> : null}
              {s.excerpt ? <span className="aiqa-docs__excerpt">{s.excerpt}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
