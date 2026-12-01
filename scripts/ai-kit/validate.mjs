#!/usr/bin/env node
// Checks the kit's sources in `ai-kit/` before they are synced: every skill card against the schema,
// every file a card names, every workflow link, and the front matter of instructions, prompts and agents.
//
//   node scripts/ai-kit/validate.mjs        exit 1 and list every problem, or print a one-line summary
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { skillCard } from './card-schema.mjs';
import { checkKitEvals } from './skill-output.mjs';
import { splitFrontMatter } from './sync.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOLS = new Set(['read', 'search', 'edit', 'execute', 'todo', 'agent', 'web']);
/** The folders every skill has, and what each must hold. */
export const ANATOMY = {
  assets: 'the output schema (named by the card)',
  references: 'background the skill relies on',
  scripts: 'check-output.mjs, which checks an output against the schema and the eval',
  examples: 'a worked example, including sample-output.json (the answer to the eval)',
  evals: 'a fixture with planted issues and expected.json',
};

const exists = (p) => fs.existsSync(p);
const dirs = (p) =>
  exists(p)
    ? fs
        .readdirSync(p, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];
const files = (p, suffix) =>
  exists(p)
    ? fs
        .readdirSync(p)
        .filter((f) => f.endsWith(suffix))
        .sort()
    : [];

/** Every problem in the kit rooted at `root`, as "path: message" strings. Empty when all is well. */
export function validateKit(root = ROOT) {
  const kit = path.join(root, 'ai-kit');
  const problems = [];
  const fail = (where, msg) => problems.push(`${path.relative(root, where).replaceAll('\\', '/')}: ${msg}`);
  const skills = dirs(path.join(kit, 'skills'));
  const known = new Set(skills);

  if (!exists(path.join(kit, 'instructions', 'general.md'))) fail(kit, 'instructions/general.md is missing');
  if (!exists(path.join(kit, 'hooks', 'hooks.json'))) fail(kit, 'hooks/hooks.json is missing');

  for (const name of skills) {
    const dir = path.join(kit, 'skills', name);
    const skillMd = path.join(dir, 'SKILL.md');
    const cardFile = path.join(dir, 'skill-card.yaml');
    if (!exists(skillMd)) fail(dir, 'SKILL.md is missing');
    else {
      const { data, body } = splitFrontMatter(fs.readFileSync(skillMd, 'utf8'));
      if (data.name !== name)
        fail(skillMd, `front matter name "${data.name}" must equal the folder name "${name}"`);
      if (typeof data.description !== 'string' || data.description.length < 20)
        fail(
          skillMd,
          'front matter needs a description of at least 20 characters (assistants pick skills by it)',
        );
      if (body.trim().length < 200)
        fail(skillMd, 'the body is too short to guide anyone; say how to do the work');
    }
    for (const [folder, holds] of Object.entries(ANATOMY))
      if (!exists(path.join(dir, folder)) || !fs.readdirSync(path.join(dir, folder)).length)
        fail(dir, `${folder}/ is missing or empty; it holds ${holds}`);
    if (!exists(path.join(dir, 'scripts', 'check-output.mjs')))
      fail(dir, 'scripts/check-output.mjs is missing');
    if (!exists(path.join(dir, 'examples', 'sample-output.json')))
      fail(dir, 'examples/sample-output.json is missing (the golden answer to the eval)');
    if (!exists(cardFile)) {
      fail(dir, 'skill-card.yaml is missing');
      continue;
    }
    let raw;
    try {
      raw = parseYaml(fs.readFileSync(cardFile, 'utf8'));
    } catch (e) {
      fail(cardFile, `not valid YAML: ${e.message}`);
      continue;
    }
    const parsed = skillCard.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        fail(cardFile, `${issue.path.join('.') || '(root)'}: ${issue.message}`);
      continue;
    }
    const card = parsed.data;
    if (card.name !== name) fail(cardFile, `name "${card.name}" must equal the folder name "${name}"`);
    for (const o of card.outputs)
      if (o.schema && !exists(path.join(dir, o.schema)))
        fail(cardFile, `outputs.${o.name}.schema ${o.schema} not found`);
    for (const s of card.execution.scripts)
      if (!exists(path.join(root, s))) fail(cardFile, `execution.scripts: ${s} not found`);
    const schemaOutput = card.outputs.find((o) => o.schema);
    if (!schemaOutput) fail(cardFile, 'outputs: one output needs a schema (a JSON schema in assets/)');
    else if (!schemaOutput.schema.startsWith('assets/'))
      fail(cardFile, `outputs.${schemaOutput.name}.schema must be in assets/`);
    if (!card.evals) fail(cardFile, 'evals is missing: name a fixture and expected.json under evals/');
    else
      for (const k of ['fixture', 'expected'])
        if (!exists(path.join(dir, card.evals[k]))) fail(cardFile, `evals.${k} ${card.evals[k]} not found`);
    for (const k of ['before', 'after', 'related'])
      for (const other of card.workflow[k])
        if (!known.has(other)) fail(cardFile, `workflow.${k} names "${other}", which is not a skill here`);
  }

  for (const f of files(path.join(kit, 'instructions'), '.instructions.md')) {
    const p = path.join(kit, 'instructions', f);
    const { data, body } = splitFrontMatter(fs.readFileSync(p, 'utf8'));
    if (typeof data.applyTo !== 'string') fail(p, 'front matter needs applyTo (the glob these rules cover)');
    if (typeof data.description !== 'string') fail(p, 'front matter needs a description');
    if (!/^## Mandatory/m.test(body) || !/^## Forbidden/m.test(body))
      fail(p, 'needs "## Mandatory" and "## Forbidden" sections');
  }

  for (const f of files(path.join(kit, 'prompts'), '.prompt.md')) {
    const p = path.join(kit, 'prompts', f);
    const { data } = splitFrontMatter(fs.readFileSync(p, 'utf8'));
    if (typeof data.description !== 'string') fail(p, 'front matter needs a description');
    if (data.agent !== 'agent' && data.agent !== 'ask' && data.agent !== 'edit')
      fail(p, 'agent must be agent, ask or edit');
    for (const t of data.tools ?? []) if (!TOOLS.has(t)) fail(p, `unknown tool "${t}"`);
  }

  for (const f of files(path.join(kit, 'agents'), '.agent.md')) {
    const p = path.join(kit, 'agents', f);
    const { data } = splitFrontMatter(fs.readFileSync(p, 'utf8'));
    const expected = f.replace(/\.agent\.md$/, '');
    if (data.name !== expected) fail(p, `name must be "${expected}"`);
    if (typeof data.description !== 'string') fail(p, 'front matter needs a description');
    if (!Array.isArray(data.tools) || !data.tools.length) fail(p, 'front matter needs a tools list');
    for (const t of data.tools ?? []) if (!TOOLS.has(t)) fail(p, `unknown tool "${t}"`);
    for (const s of data['x-skills'] ?? [])
      if (!known.has(s)) fail(p, `x-skills names "${s}", which is not a skill here`);
  }

  // Every eval's golden answer must fit its schema and pass its own expectations, offline.
  let evals = 0;
  if (exists(path.join(kit, 'skills')) && exists(path.join(kit, 'prompts')))
    for (const r of checkKitEvals(root)) {
      evals++;
      for (const p of r.problems) fail(r.dir, `eval: ${p}`);
    }

  return { problems, skills: skills.length, evals };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { problems, skills, evals } = validateKit();
  if (problems.length) {
    console.error(`ai-kit: ${problems.length} problem(s) in ai-kit/:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(
    `ai-kit: ${skills} skills, cards, instructions, prompts and agents are valid; ${evals} evals pass offline.`,
  );
}
