/**
 * Redaction for API snapshots. A response holds values that differ on every run (ids, timestamps,
 * SKUs made from the test's seed); a snapshot of it would never match twice. `redact` swaps each
 * such value for a numbered placeholder. The same value always gets the same placeholder within one
 * call, so a snapshot still shows which fields hold the same id (an order's id inside its own
 * `instance` link, say), while the shape and every stable value are compared as they are.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TIMESTAMP = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g;

export interface RedactOptions {
  /** Further values to redact wherever they appear, each with the label its placeholder gets. */
  values?: Record<string, string>;
}

/** A deep copy of the value with run-specific strings replaced, keys sorted for a stable diff. */
export function redact(value: unknown, options: RedactOptions = {}): unknown {
  const seen = new Map<string, string>();
  const counts = new Map<string, number>();
  const placeholder = (label: string, original: string) => {
    const key = `${label}:${original.toLowerCase()}`;
    let found = seen.get(key);
    if (!found) {
      const n = (counts.get(label) ?? 0) + 1;
      counts.set(label, n);
      found = `<${label}-${n}>`;
      seen.set(key, found);
    }
    return found;
  };
  const extra = Object.entries(options.values ?? {}).sort(([a], [b]) => b.length - a.length);

  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') {
      let text = node;
      for (const [original, label] of extra) text = text.split(original).join(placeholder(label, original));
      return text
        .replace(UUID, (m) => placeholder('uuid', m))
        .replace(TIMESTAMP, (m) => placeholder('time', m));
    }
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === 'object') {
      return Object.fromEntries(
        Object.keys(node)
          .sort((a, b) => a.localeCompare(b, 'en'))
          .map((key) => [key, visit((node as Record<string, unknown>)[key])]),
      );
    }
    return node;
  };
  return visit(value);
}

/** The redacted value as the text a snapshot file holds: two-space JSON with a final newline. */
export const snapshotText = (value: unknown, options?: RedactOptions) =>
  `${JSON.stringify(redact(value, options), null, 2)}\n`;
