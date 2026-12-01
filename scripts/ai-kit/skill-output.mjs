#!/usr/bin/env node
// Checks what a skill produced: that its JSON output has the shape of the schema in the skill's assets/
// (named by its card), and, given the skill's evals/expected.json, how many of the planted issues it found.
// Every skill's scripts/check-output.mjs calls this; the kit eval runner (aiqa agents eval kit) and the
// unit tests use the same functions, so a skill is judged the same way everywhere.
//
//   node ai-kit/skills/<name>/scripts/check-output.mjs <output.json> [--expected evals/expected.json]
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

const typeOf = (v) =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;

/**
 * The part of JSON Schema the kit's schemas use: type, required, properties, additionalProperties
 * (false), items, enum, minItems, minimum. Returns "where: what" problems; empty when it fits.
 */
export function checkSchema(schema, value, where = '$') {
  const problems = [];
  if (schema.enum && !schema.enum.includes(value))
    problems.push(`${where}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (schema.type) {
    const types = [schema.type].flat();
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === 'integer' && types.includes('number')))
      return [...problems, `${where}: expected ${types.join(' or ')}, got ${actual}`];
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? [])
      if (!(key in value)) problems.push(`${where}: ${key} is required`);
    for (const [key, sub] of Object.entries(schema.properties ?? {}))
      if (key in value) problems.push(...checkSchema(sub, value[key], `${where}.${key}`));
    if (schema.additionalProperties === false)
      for (const key of Object.keys(value))
        if (!(key in (schema.properties ?? {}))) problems.push(`${where}: unexpected property ${key}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems)
      problems.push(`${where}: needs at least ${schema.minItems} item(s)`);
    if (schema.items)
      value.forEach((v, i) => problems.push(...checkSchema(schema.items, v, `${where}[${i}]`)));
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum)
    problems.push(`${where}: below the minimum ${schema.minimum}`);
  return problems;
}

/**
 * Scores an output against an eval's expectations. Each `mustFind` pattern (a case-insensitive regular
 * expression) must match somewhere in the output; each `mustNotFind` must not (a line opted out with a
 * reason, a false alarm the fixture invites). Patterns match the JSON text, so a finding counts
 * wherever in the output the skill put it.
 */
export function scoreOutput(expected, output) {
  const text = typeof output === 'string' ? output : JSON.stringify(output);
  const hit = (p) => new RegExp(p.pattern, 'i').test(text);
  const found = expected.mustFind.filter(hit).map((p) => p.id);
  const missed = expected.mustFind.filter((p) => !hit(p)).map((p) => p.id);
  const falseAlarms = (expected.mustNotFind ?? []).filter(hit).map((p) => p.id);
  const recall = expected.mustFind.length ? found.length / expected.mustFind.length : 1;
  const gate = expected.gate ?? 0.8;
  return { found, missed, falseAlarms, recall, gate, passed: recall >= gate && falseAlarms.length === 0 };
}

/** The shape every evals/expected.json must have; returns problems. */
export function checkExpected(expected) {
  const problems = [];
  if (!Array.isArray(expected?.mustFind) || !expected.mustFind.length)
    problems.push('mustFind needs at least one entry');
  for (const p of [...(expected?.mustFind ?? []), ...(expected?.mustNotFind ?? [])]) {
    if (!p.id || !p.pattern || !p.why)
      problems.push(`each entry needs id, pattern and why (${JSON.stringify(p)})`);
    else
      try {
        new RegExp(p.pattern, 'i');
      } catch (e) {
        problems.push(`${p.id}: pattern is not a regular expression (${e.message})`);
      }
  }
  if (expected?.gate !== undefined && (expected.gate <= 0 || expected.gate > 1))
    problems.push('gate must be between 0 and 1');
  return problems;
}

/** The JSON schema a skill's output must match: the `schema` of the card's first output that names one. */
export function schemaPathOf(skillDir) {
  const card = parseYaml(fs.readFileSync(path.join(skillDir, 'skill-card.yaml'), 'utf8'));
  const output = (card.outputs ?? []).find((o) => o.schema);
  return output ? path.join(skillDir, output.schema) : undefined;
}

const readReferences = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.md'))
        .sort()
        .map((f) => `--- references/${f} ---\n${fs.readFileSync(path.join(dir, f), 'utf8').trim()}`)
        .join('\n\n')
    : '';

const frontMatter = (text) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  return m ? { data: parseYaml(m[1]) ?? {}, body: m[2] } : { data: {}, body: text };
};

/**
 * Every eval in the kit under `root`: one per skill (card `evals`, golden answer in
 * examples/sample-output.json) and one per prompt (ai-kit/prompts/evals/<name>/). Each carries what a
 * model needs to run it (instructions, schema, fixture) and what scores it (expected, sample).
 */
export function listKitEvals(root) {
  const kit = path.join(root, 'ai-kit');
  const evals = [];
  const skillsDir = path.join(kit, 'skills');
  for (const name of fs.readdirSync(skillsDir).sort()) {
    const dir = path.join(skillsDir, name);
    const cardFile = path.join(dir, 'skill-card.yaml');
    if (!fs.existsSync(cardFile)) continue;
    const card = parseYaml(fs.readFileSync(cardFile, 'utf8'));
    if (!card.evals) continue;
    const schemaFile = schemaPathOf(dir);
    const sampleFile = path.join(dir, 'examples', 'sample-output.json');
    evals.push({
      kind: 'skill',
      name,
      version: card.version,
      dir,
      instructions: frontMatter(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')).body,
      // The background SKILL.md points at (rule lists, tables): an assistant running the skill reads
      // these too, so a model under eval gets them, or it cannot use the names the eval looks for.
      references: readReferences(path.join(dir, 'references')),
      schema:
        schemaFile && fs.existsSync(schemaFile) ? JSON.parse(fs.readFileSync(schemaFile, 'utf8')) : undefined,
      fixture: fs.readFileSync(path.join(dir, card.evals.fixture), 'utf8'),
      expected: JSON.parse(fs.readFileSync(path.join(dir, card.evals.expected), 'utf8')),
      sample: fs.existsSync(sampleFile) ? fs.readFileSync(sampleFile, 'utf8') : undefined,
    });
  }
  const promptsDir = path.join(kit, 'prompts');
  for (const f of fs
    .readdirSync(promptsDir)
    .filter((x) => x.endsWith('.prompt.md'))
    .sort()) {
    const name = f.replace(/\.prompt\.md$/, '');
    const { data, body } = frontMatter(fs.readFileSync(path.join(promptsDir, f), 'utf8'));
    const dir = path.join(promptsDir, 'evals', name);
    const read = (file) =>
      fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : undefined;
    const expected = read('expected.json');
    evals.push({
      kind: 'prompt',
      name,
      version: data['x-version'],
      dir,
      instructions: body,
      fixture: read('fixture.md'),
      expected: expected ? JSON.parse(expected) : undefined,
      sample: read('sample-output.md'),
    });
  }
  return evals;
}

/**
 * Scores the golden answers, offline: the sample matches the schema and passes its own eval. A failure
 * means the eval or the example drifted from the skill, not that a model did badly.
 */
export function checkKitEvals(root, only) {
  return listKitEvals(root)
    .filter((e) => !only || e.name === only)
    .map((e) => {
      const problems = [];
      if (!e.version)
        problems.push(e.kind === 'prompt' ? 'front matter needs x-version' : 'card needs a version');
      if (!e.fixture) problems.push('the eval has no fixture');
      if (!e.expected) problems.push('the eval has no expected.json');
      else problems.push(...checkExpected(e.expected));
      if (!e.sample)
        problems.push(
          e.kind === 'skill' ? 'examples/sample-output.json is missing' : 'sample-output.md is missing',
        );
      let score;
      if (e.sample && e.expected && !problems.length) {
        let output = e.sample;
        if (e.kind === 'skill') {
          try {
            output = JSON.parse(e.sample);
          } catch (err) {
            problems.push(`examples/sample-output.json is not JSON (${err.message})`);
          }
          if (!e.schema) problems.push('no output schema (assets/, named by the card)');
          else if (typeof output === 'object')
            problems.push(...checkSchema(e.schema, output).map((p) => `sample-output.json ${p}`));
        }
        score = scoreOutput(e.expected, output);
        if (!score.passed)
          problems.push(
            `the sample does not pass its eval (missed: ${score.missed.join(', ') || 'none'}; false alarms: ${score.falseAlarms.join(', ') || 'none'})`,
          );
      }
      return { kind: e.kind, name: e.name, version: e.version, dir: e.dir, problems, score };
    });
}

/** Command line, run from a skill's scripts/check-output.mjs with that skill's folder. */
export function main(skillDir, argv) {
  const [file, ...rest] = argv;
  if (!file) {
    console.error('Usage: check-output.mjs <output.json> [--expected <expected.json>]');
    return 2;
  }
  const schemaFile = schemaPathOf(skillDir);
  if (!schemaFile) {
    console.error('This skill names no output schema in its card.');
    return 2;
  }
  const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8'));
  const output = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = checkSchema(schema, output);
  for (const p of problems) console.error(`  ${p}`);
  const at = rest.indexOf('--expected');
  if (at >= 0) {
    const score = scoreOutput(JSON.parse(fs.readFileSync(rest[at + 1], 'utf8')), output);
    console.log(
      `found ${score.found.length} of ${score.found.length + score.missed.length} (gate ${score.gate * 100}%)${score.missed.length ? `; missed: ${score.missed.join(', ')}` : ''}${score.falseAlarms.length ? `; false alarms: ${score.falseAlarms.join(', ')}` : ''}`,
    );
    if (!score.passed) return 1;
  }
  console.log(problems.length ? `${problems.length} schema problem(s)` : 'output matches the schema');
  return problems.length ? 1 : 0;
}
