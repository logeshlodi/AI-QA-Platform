// What "Ask the docs" shows, shared by the API route and the browser panel. No server imports here:
// the panel is a client component.

/** One numbered source, as the panel lists it: where it is, how far to trust it, a short excerpt. */
export interface DocsSource {
  n: number;
  label: string;
  path: string;
  line?: number;
  source: string;
  trust: 'trusted' | 'untrusted';
  excerpt: string;
}

/**
 * The panel's answer. `off`: the knowledge index is not in use here, with the reason. `answer`: the
 * model's text, every [n] checked against the sources. `sources-only` and `not-in-docs`: no answer is
 * shown, only the sources and why (ADR 0004: the panel still helps with AI off).
 */
export interface DocsAnswer {
  state: 'off' | 'answer' | 'sources-only' | 'not-in-docs';
  text?: string;
  reason?: string;
  /** hybrid (keywords and meaning) or keyword (no embedding model, or a keyword-only index). */
  mode?: 'hybrid' | 'keyword';
  sources: DocsSource[];
}

/** Splits an answer into text and [n] citations, so the panel can link each one to its source. */
export function citationParts(text: string): ({ text: string } | { cite: number })[] {
  const parts: ({ text: string } | { cite: number })[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[(\d{1,2})\]/g)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ cite: Number(match[1]) });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
