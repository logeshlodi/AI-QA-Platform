#!/usr/bin/env node
// One source, three assistants. `ai-kit/` holds the instructions, prompts, agents, skills and hooks
// once; this script writes each assistant's own layout from it:
//
//   GitHub Copilot   .github/copilot-instructions.md, .github/instructions, prompts, agents, skills, hooks
//   Claude Code      CLAUDE.md, .claude/agents, .claude/commands, .claude/skills, .claude/settings.json
//   Codex and others AGENTS.md, .codex/skills
//
//   node scripts/ai-kit/sync.mjs           write every generated file, remove stale ones
//   node scripts/ai-kit/sync.mjs --check   change nothing; exit 1 and list the drift if any file differs
//
// Generated files carry a note saying so; edit `ai-kit/` and run this again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml, stringify as toYaml } from 'yaml';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KIT = 'ai-kit';
const NOTE = (from) => `<!-- Generated from ${from} by pnpm ai-kit:sync. Edit the source, not this file. -->`;

/** The folders this script owns entirely: anything in them it did not write is stale. */
export const MANAGED_DIRS = [
  '.github/instructions',
  '.github/prompts',
  '.github/agents',
  '.github/skills',
  '.claude/agents',
  '.claude/commands',
  '.claude/skills',
  '.codex/skills',
];
/** Single files it owns. */
export const MANAGED_FILES = [
  '.github/copilot-instructions.md',
  '.github/hooks/ai-kit.json',
  '.claude/settings.json',
  'AGENTS.md',
  'CLAUDE.md',
];

/** Copilot's tool names to Claude Code's. */
const CLAUDE_TOOLS = {
  read: ['Read', 'Grep', 'Glob'],
  search: ['Grep', 'Glob'],
  edit: ['Edit', 'Write'],
  execute: ['Bash'],
  todo: ['TodoWrite'],
  agent: ['Task'],
  web: ['WebFetch', 'WebSearch'],
};

/** `---\nyaml\n---\nbody` -> { data, body }. A file without front matter has empty data. */
export function splitFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  return m ? { data: parseYaml(m[1]) ?? {}, body: m[2] } : { data: {}, body: text };
}

/** Front matter back to text; keys starting with `x-` are the kit's own and are dropped. */
export function joinFrontMatter(data, body) {
  const kept = Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith('x-')));
  if (!Object.keys(kept).length) return body;
  return `---\n${toYaml(kept, { lineWidth: 0 }).trimEnd()}\n---\n${body}`;
}

/** Insert the generated-file note after the front matter (or at the top). */
function withNote(text, from) {
  const { data, body } = splitFrontMatter(text);
  return joinFrontMatter(data, `${NOTE(from)}\n\n${body.replace(/^\n+/, '')}`);
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    .sort();
}

const rel = (root, file) => path.relative(root, file).replaceAll('\\', '/');
/** Text with Windows line endings (a checkout with core.autocrlf) read as if it had Unix ones. */
const lf = (text) => text.replace(/\r\n/g, '\n');
const readText = (file) => lf(fs.readFileSync(file, 'utf8'));
const read = (root, p) => readText(path.join(root, p));

/** Every file the kit generates, as repository-relative path -> content. Pure: reads, never writes. */
export function buildOutputs(root = ROOT) {
  const out = new Map();
  const kit = path.join(root, KIT);
  const general = read(root, `${KIT}/instructions/general.md`);
  const ruleFiles = listFiles(path.join(kit, 'instructions')).filter((f) => f.endsWith('.instructions.md'));
  const promptFiles = listFiles(path.join(kit, 'prompts')).filter((f) => f.endsWith('.prompt.md'));
  const agentFiles = listFiles(path.join(kit, 'agents')).filter((f) => f.endsWith('.agent.md'));
  const skillDirs = fs
    .readdirSync(path.join(kit, 'skills'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  // Instructions: Copilot reads the general file and the path-scoped ones; the others get one file.
  out.set('.github/copilot-instructions.md', withNote(general, `${KIT}/instructions/general.md`));
  const scoped = [];
  for (const file of ruleFiles) {
    const name = path.basename(file);
    const text = readText(file);
    out.set(`.github/instructions/${name}`, withNote(text, rel(root, file)));
    const { data, body } = splitFrontMatter(text);
    // The file's own H1 becomes this section's heading; its sections move one level down.
    const lines = body.trim().split('\n');
    const title = lines[0].startsWith('# ') ? lines.shift().slice(2) : data.description;
    const rest = lines
      .join('\n')
      .trim()
      .replace(/^(#+) /gm, '#$1 ');
    scoped.push(`## ${title}\n\nApplies to \`${data.applyTo}\`.\n\n${rest}\n`);
  }
  const skillIndex = skillDirs
    .map((name) => {
      const { data } = splitFrontMatter(read(root, `${KIT}/skills/${name}/SKILL.md`));
      return `- **${name}**: ${data.description}`;
    })
    .join('\n');
  const agentsMd = [
    NOTE(`${KIT}/instructions`),
    '',
    general.trim(),
    '',
    '# Rules by file type',
    '',
    'GitHub Copilot applies these per path; other assistants read them here.',
    '',
    scoped.join('\n'),
    '# Skills',
    '',
    'Each skill is a folder under `.codex/skills/`, `.claude/skills/` and `.github/skills/` (the same',
    'content), with a SKILL.md to follow and a skill-card.yaml saying what it needs and gives.',
    '',
    skillIndex,
    '',
  ].join('\n');
  out.set('AGENTS.md', agentsMd);
  out.set(
    'CLAUDE.md',
    `${NOTE(`${KIT}/instructions`)}\n\n# Claude Code\n\nThe project's instructions, rules by file type and skill list are in @AGENTS.md; follow them.\nSlash commands are in \`.claude/commands/\`, subagents in \`.claude/agents/\`, skills in \`.claude/skills/\`.\nHooks in \`.claude/settings.json\` block unsafe commands, log every tool call and format each edit.\n`,
  );

  // Prompts: Copilot prompt files as they are; Claude slash commands with description and hint only.
  for (const file of promptFiles) {
    const name = path.basename(file);
    const text = readText(file);
    out.set(`.github/prompts/${name}`, withNote(text, rel(root, file)));
    const { data, body } = splitFrontMatter(text);
    const cmd = { description: data.description };
    if (data['argument-hint']) cmd['argument-hint'] = data['argument-hint'];
    out.set(
      `.claude/commands/${name.replace(/\.prompt\.md$/, '.md')}`,
      joinFrontMatter(cmd, `${NOTE(rel(root, file))}\n\n${body.replace(/^\n+/, '')}`),
    );
  }

  // Agents: Copilot custom agents; Claude subagents with Claude's tool names.
  for (const file of agentFiles) {
    const name = path.basename(file);
    const text = readText(file);
    out.set(`.github/agents/${name}`, withNote(text, rel(root, file)));
    const { data, body } = splitFrontMatter(text);
    const tools = [...new Set((data.tools ?? []).flatMap((t) => CLAUDE_TOOLS[t] ?? []))];
    out.set(
      `.claude/agents/${name.replace(/\.agent\.md$/, '.md')}`,
      joinFrontMatter(
        { name: data.name, description: data.description, tools: tools.join(', ') },
        `${NOTE(rel(root, file))}\n\n${body.replace(/^\n+/, '')}`,
      ),
    );
  }

  // Skills: the same folder for every assistant, byte for byte (the card and examples included).
  for (const name of skillDirs) {
    for (const file of listFiles(path.join(kit, 'skills', name))) {
      const inner = rel(path.join(kit, 'skills'), file);
      const content = Buffer.from(readText(file));
      for (const dest of ['.github/skills', '.claude/skills', '.codex/skills'])
        out.set(`${dest}/${inner}`, content);
    }
  }

  // Hooks: one list, written in Claude Code's settings format, which VS Code's agent hooks also read.
  const hooks = JSON.parse(read(root, `${KIT}/hooks/hooks.json`));
  const toEvents = () =>
    Object.fromEntries(
      Object.entries(hooks.events).map(([event, entries]) => [
        event,
        entries.map((e) => ({
          matcher: e.matcher ?? '*',
          hooks: [{ type: 'command', command: `node ${e.script}`, timeout: e.timeoutSeconds ?? 30 }],
        })),
      ]),
    );
  const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
  out.set('.claude/settings.json', json({ hooks: toEvents() }));
  out.set('.github/hooks/ai-kit.json', json({ hooks: toEvents() }));
  return out;
}

/** What differs between the expected outputs and the disk: missing or changed, and stale. */
export function diffOutputs(outputs, root = ROOT) {
  const changed = [];
  for (const [p, content] of outputs) {
    const file = path.join(root, p);
    if (!fs.existsSync(file) || readText(file) !== lf(String(content))) changed.push(p);
  }
  const stale = MANAGED_DIRS.flatMap((d) => listFiles(path.join(root, d)).map((f) => rel(root, f))).filter(
    (p) => !outputs.has(p),
  );
  return { changed, stale };
}

function main(args) {
  const outputs = buildOutputs();
  const { changed, stale } = diffOutputs(outputs);
  if (args.includes('--check')) {
    if (!changed.length && !stale.length)
      return console.log(`ai-kit: ${outputs.size} generated files up to date.`);
    console.error(
      'ai-kit: generated files differ from ai-kit/. Run `pnpm ai-kit:sync` and commit the result.',
    );
    for (const p of changed) console.error(`  changed or missing  ${p}`);
    for (const p of stale) console.error(`  stale               ${p}`);
    process.exit(1);
  }
  for (const p of changed) {
    fs.mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, p), outputs.get(p));
  }
  for (const p of stale) fs.rmSync(path.join(ROOT, p));
  console.log(`ai-kit: ${changed.length} written, ${stale.length} removed, ${outputs.size} in all.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
