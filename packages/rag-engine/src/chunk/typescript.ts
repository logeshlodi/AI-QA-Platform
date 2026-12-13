// TypeScript chunker: one chunk per top-level symbol, found with the TypeScript compiler's parser.
//
// Why the compiler and not a regular expression: a class, a function or a `test.describe` block ends
// where its braces close, which only a parser knows reliably (strings and template literals can hold
// braces). The parser is the `typescript` package the repository already builds with; it is used
// here only to read the syntax tree, never to type-check.
import ts from 'typescript';
import type { TextChunk } from './markdown';

/** The name to show for a top-level statement: a symbol name, or a test's title. */
function statementName(node: ts.Statement, source: ts.SourceFile): string {
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node)) &&
    node.name
  ) {
    return node.name.text;
  }
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.map((d) => d.name.getText(source)).join(', ');
  }
  // test('title', …), test.describe('title', …), it('title', …): use the callee and the title.
  if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) {
    const call = node.expression;
    const title = call.arguments[0];
    const callee = call.expression.getText(source);
    if (title && (ts.isStringLiteral(title) || ts.isNoSubstitutionTemplateLiteral(title))) {
      return `${callee}: ${title.text}`;
    }
    return callee;
  }
  return '';
}

/** Members of a class, each as its own piece, for classes too long to keep whole. */
function classPieces(node: ts.ClassDeclaration, source: ts.SourceFile): { name: string; node: ts.Node }[] {
  const className = node.name?.text ?? 'class';
  return node.members.map((member) => ({
    name: `${className}.${member.name?.getText(source) ?? 'constructor'}`,
    node: member,
  }));
}

/**
 * Splits a TypeScript file into chunks of whole top-level statements. Imports are dropped (they say
 * little on their own). Small neighbouring statements are merged up to `maxChars`; a class larger
 * than `maxChars` is split by member, each piece headed `Class.member`. A leading comment stays with
 * the statement it describes.
 */
export function chunkTypeScript(text: string, fileName = 'file.ts', maxChars = 1500): TextChunk[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const pieces: { name: string; text: string; line: number }[] = [];

  const add = (name: string, node: ts.Node): void => {
    const start = node.getFullStart();
    const body = text.slice(start, node.getEnd()).trim();
    if (!body) return;
    // The line of the first non-blank character, comments included.
    const firstChar = start + (text.slice(start).length - text.slice(start).trimStart().length);
    pieces.push({ name, text: body, line: source.getLineAndCharacterOfPosition(firstChar).line + 1 });
  };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isImportEqualsDeclaration(statement)) continue;
    const length = statement.getEnd() - statement.getFullStart();
    if (ts.isClassDeclaration(statement) && length > maxChars) {
      for (const piece of classPieces(statement, source)) add(piece.name, piece.node);
    } else add(statementName(statement, source), statement);
  }

  const chunks: TextChunk[] = [];
  let current: TextChunk | undefined;
  for (const piece of pieces) {
    if (current && current.text.length + piece.text.length + 2 <= maxChars) {
      current.text += `\n\n${piece.text}`;
      if (piece.name) current.heading = current.heading ? `${current.heading}, ${piece.name}` : piece.name;
      continue;
    }
    if (current) chunks.push(current);
    current = { heading: piece.name, text: piece.text, line: piece.line };
  }
  if (current) chunks.push(current);
  return chunks;
}
