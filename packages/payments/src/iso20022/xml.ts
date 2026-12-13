import { readFileSync } from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { validateXML } from 'xmllint-wasm';

/**
 * XML plumbing shared by the ISO 20022 messages: a tiny element builder that escapes text, a parser
 * that keeps attributes (Ccy on amounts), and validation against the official XSDs in schemas/.
 */

/** An element: name, then text or children (undefined children are left out, for optional elements). */
export type Node = [
  name: string,
  content: string | (Node | undefined)[],
  attributes?: Record<string, string>,
];

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function render(node: Node, depth: number): string {
  const [name, content, attributes] = node;
  const pad = '  '.repeat(depth);
  const attrs = Object.entries(attributes ?? {})
    .map(([k, v]) => ` ${k}="${escape(v)}"`)
    .join('');
  if (typeof content === 'string') return `${pad}<${name}${attrs}>${escape(content)}</${name}>`;
  const children = content.filter((c): c is Node => c !== undefined).map((c) => render(c, depth + 1));
  return `${pad}<${name}${attrs}>\n${children.join('\n')}\n${pad}</${name}>`;
}

/** A whole document: <Document xmlns="urn:iso:std:iso:20022:tech:xsd:{message}">. */
export function document(message: string, root: Node): string {
  const doc: Node = ['Document', [root], { xmlns: `urn:iso:std:iso:20022:tech:xsd:${message}` }];
  return `<?xml version="1.0" encoding="UTF-8"?>\n${render(doc, 0)}\n`;
}

/** Amounts are decimals with the currency's minor units: 1234 minor units of EUR is "12.34". */
export const decimal = (minor: number, digits = 2) => (minor / 10 ** digits).toFixed(digits);
export const minorUnits = (amount: string, digits = 2) => Math.round(Number(amount) * 10 ** digits);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  // Identifiers like "000123" and amounts like "12.50" must stay text, exactly as sent.
  parseTagValue: false,
  // Repeated elements are always arrays, so one transaction and ten read the same way.
  isArray: (name) => ['PmtInf', 'CdtTrfTxInf', 'Ustrd'].includes(name),
});

/** The parsed <Document>, after checking its namespace is the message we expect. */
export function parseDocument(xml: string, message: string): Record<string, unknown> {
  const parsed = parser.parse(xml) as { Document?: Record<string, unknown> };
  const doc = parsed.Document;
  if (!doc) throw new Error('not an ISO 20022 document: no <Document> root');
  const ns = doc['@xmlns'];
  if (ns !== `urn:iso:std:iso:20022:tech:xsd:${message}`)
    throw new Error(`expected a ${message} document, got namespace ${String(ns)}`);
  return doc;
}

const SCHEMAS = path.resolve(__dirname, '../../schemas');
const schemaCache = new Map<string, string>();

/** Validates against the official XSD for the message. Each error names its line, as xmllint reports it. */
export async function validateAgainstXsd(
  xml: string,
  message: 'pain.001.001.09' | 'pacs.008.001.08',
): Promise<{ valid: boolean; errors: string[] }> {
  let schema = schemaCache.get(message);
  if (!schema) {
    schema = readFileSync(path.join(SCHEMAS, `${message}.xsd`), 'utf8');
    schemaCache.set(message, schema);
  }
  const result = await validateXML({
    xml: [{ fileName: 'message.xml', contents: xml }],
    schema: [{ fileName: `${message}.xsd`, contents: schema }],
  });
  return {
    valid: result.valid,
    errors: result.errors.map((e) => (e.loc ? `line ${e.loc.lineNumber}: ${e.message}` : e.message)),
  };
}
