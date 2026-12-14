// Story parser (Phase 11, Sprint A0): a user story with acceptance criteria in, as Gherkin, Markdown
// or plain text; testable conditions, gaps and questions out, as the story → conditions hand-off.
// Rules only: Given/When/Then, "should" and "must" sentences, numbers and limits. No model is asked
// here; the requirement agent (Sprint A2) uses a model only to word the gaps this finds.
import {
  checkHandoff,
  type Condition,
  type Gap,
  type GapKind,
  type Limit,
  type StoryConditions,
} from '../handoffs';

type Format = StoryConditions['story']['format'];

const STEP = /^(given|when|then|and|but)\b\s*/i;
const RULE = /\b(should|must|shall|will|cannot|can't|can not|may not|is not allowed|are not allowed)\b/i;
const VAGUE =
  /\b(fast|quick(?:ly)?|slow|easy|easily|simple|user[- ]friendly|intuitive|nice|good|appropriate(?:ly)?|proper(?:ly)?|correct(?:ly)?|reasonable|as expected|etc\.?|and so on|seamless(?:ly)?|clear(?:ly)?|robust)\b/i;
const NEGATIVE =
  /\b(error|invalid|wrong|fail(?:s|ed|ure)?|reject(?:s|ed)?|denied|empty|missing|not allowed|cannot|can't|blocked|disabled|unavailable|locked|expired|too (?:many|long|short)|exceed(?:s|ed)?)\b/i;
const OVER_LIMIT_OUTCOME =
  /\b(error|message|warn(?:s|ing)?|reject(?:s|ed)?|block(?:s|ed)?|disabl(?:e|es|ed)|prevent(?:s|ed)?|not allowed|cannot|can't|refus(?:e|es|ed)|stop(?:s|ped)?|truncat(?:e|es|ed))\b/i;
const OPEN = /(?:\b(?:tbd|tbc|todo|to be (?:decided|confirmed|defined)|unknown)\b)|(?:\?\s*$)/i;

/** A story longer than this is a document, not a story: split it first. */
export const MAX_STORY = 50_000;

/** Parses a story and returns the checked hand-off. Throws on a story over MAX_STORY characters. */
export function parseStory(input: string): StoryConditions {
  if (input.length > MAX_STORY)
    throw new RangeError(`A story is at most ${MAX_STORY} characters; this one has ${input.length}.`);
  const text = input.replace(/\r\n?/g, '\n').trim();
  const format = detectFormat(text);
  const blocks = format === 'gherkin' ? gherkinBlocks(text) : criteriaBlocks(text);
  const conditions = blocks.map((b, i) => toCondition(`AC${i + 1}`, b));
  const header = storyHeader(text);
  const gaps = findGaps(conditions, header);
  return checkHandoff('story-conditions', {
    story: { title: storyTitle(text, format), format, ...header },
    conditions,
    gaps,
    questions: [...new Set(gaps.map((g) => g.question))],
  });
}

function detectFormat(text: string): Format {
  if (/^\s*(feature|scenario(?: outline)?|background):/im.test(text)) return 'gherkin';
  if (/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s)/m.test(text)) return 'markdown';
  return 'text';
}

function storyTitle(text: string, format: Format): string {
  const feature = /^\s*feature:\s*(.+)$/im.exec(text)?.[1];
  const heading = /^\s*#{1,6}\s+(.+)$/m.exec(text)?.[1];
  const firstLine = text.split('\n').find((l) => l.trim())!;
  const first = format === 'text' ? (sentences(firstLine)[0] ?? firstLine).replace(/[.!]$/, '') : firstLine;
  const title = (format === 'gherkin' ? feature : heading) ?? first;
  return clip(title.replace(/^(title|story)\s*:\s*/i, '').trim(), 160) || 'Untitled story';
}

function storyHeader(text: string): Pick<StoryConditions['story'], 'asA' | 'iWant' | 'soThat'> {
  // Only the lines before the criteria: a "so that" with no full stop would otherwise run on into
  // the first scenario. Then one space between words, so each pattern below can match a literal
  // space and stay linear.
  const head = text.split(/\n[ \t]*#*[ \t]*(?:scenario|background|rule|examples|acceptance criteria)\b/i)[0]!;
  const flat = head.replace(/\s+/g, ' ');
  const asA = /\bas an? ([^,.]+?)(?:,| i (?:want|need|would like))/i.exec(flat)?.[1];
  const iWant = /\bi (?:want|need|would like) (?:to )?([^.]+?)(?:,? so that\b|\.|$)/i.exec(flat)?.[1];
  const soThat = /\bso that ([^.]+)/i.exec(flat)?.[1];
  const out: Pick<StoryConditions['story'], 'asA' | 'iWant' | 'soThat'> = {};
  if (asA) out.asA = clip(asA.trim(), 200);
  if (iWant) out.iWant = clip(iWant.trim(), 300);
  if (soThat) out.soThat = clip(soThat.trim(), 300);
  return out;
}

/** Given, When and Then steps. The Then steps are kept as outcome (see the condition schema). */
interface Steps {
  given: string[];
  when: string[];
  outcome: string[];
}
type StepKey = keyof Steps;
/** The list a step word starts: Given, When, or Then (kept as outcome). And and But keep the last one. */
function stepKey(word: string | undefined): StepKey | undefined {
  switch (word?.toLowerCase()) {
    case 'given':
      return 'given';
    case 'when':
      return 'when';
    case 'then':
    case 'and then':
      return 'outcome';
    default:
      return undefined;
  }
}
const noSteps = (): Steps => ({ given: [], when: [], outcome: [] });

interface Block {
  text: string;
  /** Written as an item under the criteria, rather than found in running text. */
  listed?: boolean;
  steps?: Steps;
  examples?: number;
}

interface Scenario {
  title: string;
  lines: string[];
  examples: number;
  inExamples: boolean;
}

/** Reads a feature file line by line: the Background's steps, then one scenario at a time. */
class GherkinReader {
  readonly blocks: Block[] = [];
  private readonly background: string[] = [];
  private current: Scenario | undefined;
  private inBackground = false;

  read(line: string): void {
    if (!line || line.startsWith('#') || line.startsWith('@')) return;
    if (this.heading(line)) return;
    if (/^(examples|scenarios):/i.test(line)) {
      if (this.current) this.current.inExamples = true;
      return;
    }
    if (this.current?.inExamples && line.startsWith('|')) {
      this.current.examples++;
      return;
    }
    if (!STEP.test(line)) return;
    if (this.inBackground) this.background.push(line);
    else this.current?.lines.push(line);
  }

  /** Background, Scenario, Feature and Rule lines; true when the line was one of them. */
  private heading(line: string): boolean {
    const scenario = /^scenario(?: outline| template)?:\s*(.*)$/i.exec(line);
    const background = /^background:/i.test(line);
    if (!scenario && !background && !/^(feature|rule):/i.test(line)) return false;
    this.close();
    this.inBackground = background;
    if (scenario)
      this.current = {
        title: scenario[1]!.trim() || 'Unnamed scenario',
        lines: [],
        examples: 0,
        inExamples: false,
      };
    return true;
  }

  close(): void {
    if (!this.current) return;
    const { title, lines, examples } = this.current;
    // Each Examples table's first row is its header.
    this.blocks.push({
      text: title,
      steps: stepsOf([...this.background, ...lines]),
      ...(examples ? { examples: Math.max(0, examples - 1) } : {}),
    });
    this.current = undefined;
  }
}

/** One block per Scenario (or Scenario Outline), with the Background's steps in front. */
function gherkinBlocks(text: string): Block[] {
  const reader = new GherkinReader();
  for (const line of text.split('\n')) reader.read(line.trim());
  reader.close();
  return reader.blocks;
}

function stepsOf(lines: string[]): Steps {
  const steps = noSteps();
  let last: StepKey = 'given';
  for (const l of lines) {
    last = stepKey(STEP.exec(l)?.[1]) ?? last;
    const rest = l.replace(STEP, '').trim();
    if (rest) steps[last].push(clip(rest, 300));
  }
  return steps;
}

/** Markdown or plain text: the lines under an "Acceptance criteria" heading when there is one, or
 * else every list item, or else every sentence that states a rule. */
function criteriaBlocks(text: string): Block[] {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /acceptance criteria|^\s*#{1,6}\s*(criteria|rules)\b/i.test(l));
  const scope = start >= 0 ? sectionAfter(lines, start) : lines;
  const items = listItems(scope);
  const candidates =
    items.length > 0
      ? items
      : sentences(scope.join(' ')).filter((s) => start >= 0 || RULE.test(s) || /\bthen\b/i.test(s));
  const listed = items.length > 0 || start >= 0;
  return candidates
    .map((c) => c.trim())
    .filter((c) => c && !/^as an? /i.test(c))
    .map((c) => ({ text: clip(c, 600), listed, ...inlineSteps(c) }));
}

function sectionAfter(lines: string[], start: number): string[] {
  const level = /^\s*(#{1,6})\s/.exec(lines[start]!)?.[1]?.length;
  const out: string[] = [];
  // The heading line may carry the criteria itself: "Acceptance criteria: the total ...".
  const inline = lines[start]!.replace(/^.*acceptance criteria\s*:?\s*/i, '').trim();
  if (inline && !lines[start]!.trim().startsWith('#')) out.push(inline);
  for (const l of lines.slice(start + 1)) {
    const heading = /^\s*(#{1,6})\s/.exec(l)?.[1]?.length;
    if (heading !== undefined && (level === undefined || heading <= level)) break;
    out.push(l);
  }
  return out;
}

function listItems(lines: string[]): string[] {
  const items: string[] = [];
  for (const l of lines) {
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(l);
    if (item) items.push(item[1]!);
    else if (items.length && l.trim() && /^\s{2,}/.test(l)) items[items.length - 1] += ` ${l.trim()}`;
  }
  return items.filter((i) => i.trim());
}

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "Given a cart with 2 items, when I remove one, then the badge shows 1" → its three parts. */
function inlineSteps(text: string): Pick<Block, 'steps'> {
  const parts = text.split(/[,;]?\s*\b(given|when|then|and then)\b\s*/i).filter((p) => p !== undefined);
  const lower = parts.map((p) => p.toLowerCase());
  if (!lower.includes('then') && !lower.includes('and then')) return {};
  const steps = noSteps();
  let key: StepKey | undefined;
  for (const [i, p] of parts.entries()) {
    const word = stepKey(lower[i]);
    if (word) key = word;
    else if (key && p.trim()) steps[key].push(clip(p.trim().replace(/[.,;]$/, ''), 300));
  }
  return steps.outcome.length ? { steps } : {};
}

function toCondition(id: string, block: Block): Condition {
  const steps = block.steps ?? noSteps();
  const all = [block.text, ...steps.given, ...steps.when, ...steps.outcome].join(' ');
  // A line listed as a criterion states a rule unless it is a placeholder ("Gift wrap: TBD") or has no
  // verb at all ("Totals"). A sentence found in running text counts only with should, must and the like.
  const stated = block.listed
    ? !OPEN.test(block.text) && block.text.trim().split(/\s+/).length >= 3
    : RULE.test(block.text);
  let kind: Condition['kind'] = stated ? 'rule' : 'note';
  if (block.steps) kind = 'given-when-then';
  const text = block.steps && !/\bthen\b/i.test(block.text) ? summarise(block.text, steps) : block.text;
  return {
    id,
    text: clip(text, 600),
    kind,
    ...steps,
    limits: readLimits(all).slice(0, 6),
    ...(block.examples !== undefined ? { examples: block.examples } : {}),
  };
}

function summarise(title: string, s: Steps): string {
  const part = (w: string, xs: string[]) => (xs.length ? ` ${w} ${xs.join(' and ')}` : '');
  return `${title}:${part('given', s.given)}${part('when', s.when)}${part('then', s.outcome)}`;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(?:\s*(%|[a-zA-Z]+(?:\s+[a-zA-Z]+)?))?`;
const LIMIT_RULES: { op: Limit['op']; re: RegExp }[] = [
  { op: 'range', re: new RegExp(String.raw`\bbetween\s+${NUM}\s+and\s+${NUM}${UNIT}`, 'gi') },
  { op: 'range', re: new RegExp(String.raw`\bfrom\s+${NUM}\s+to\s+${NUM}${UNIT}`, 'gi') },
  {
    op: 'max',
    re: new RegExp(
      String.raw`\b(?:at most|up to|no more than|not more than|maximum(?: of)?|max\.?|less than|fewer than|under|below)\s+${NUM}${UNIT}`,
      'gi',
    ),
  },
  {
    op: 'min',
    re: new RegExp(
      String.raw`\b(?:at least|no fewer than|no less than|minimum(?: of)?|min\.?|more than|greater than|over|above)\s+${NUM}${UNIT}`,
      'gi',
    ),
  },
  { op: 'within', re: new RegExp(String.raw`\b(?:within|in under|in less than)\s+${NUM}${UNIT}`, 'gi') },
  { op: 'exact', re: new RegExp(String.raw`\b(?:exactly|equal to|equals)\s+${NUM}${UNIT}`, 'gi') },
];
/** Words after a number that are part of the sentence, not its unit. */
const NOT_UNIT = /^(and|or|the|a|an|to|of|in|on|at|is|are|be|it|then|when|per|for|with)$/i;

/** Every limit the rules recognise, in the order they appear, with the values worth testing. */
export function readLimits(text: string): Limit[] {
  const found: { at: number; end: number; limit: Limit }[] = [];
  for (const { op, re } of LIMIT_RULES) {
    for (const m of text.matchAll(re)) {
      const at = m.index;
      const end = at + m[0].length;
      if (!found.some((f) => at < f.end && end > f.at)) found.push({ at, end, limit: toLimit(op, m) });
    }
  }
  return found.toSorted((a, b) => a.at - b.at).map((f) => f.limit);
}

function toLimit(op: Limit['op'], m: RegExpMatchArray): Limit {
  const range = op === 'range';
  const value = toNumber(m[1]!);
  const to = range ? toNumber(m[2]!) : undefined;
  const unit = unitOf((range ? m[3] : m[2])?.trim());
  return {
    op,
    value,
    ...(to === undefined ? {} : { to }),
    ...(unit ? { unit } : {}),
    text: clip(dropTrailingWord(m[0].trim()), 120),
    boundaries: boundaries(op, value, to),
  };
}

/** "at most 3 and" → "at most 3": a last word that belongs to the sentence, not the unit. */
function dropTrailingWord(text: string): string {
  const cut = text.lastIndexOf(' ');
  return cut > 0 && NOT_UNIT.test(text.slice(cut + 1)) ? text.slice(0, cut).trimEnd() : text;
}

function unitOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const words = raw.split(/\s+/).filter((w) => !NOT_UNIT.test(w));
  return words.length ? clip(words.join(' '), 30) : undefined;
}

function toNumber(s: string): number {
  return Number(s.replace(',', '.'));
}

/** Just below, at and just above each end of the limit. */
function boundaries(op: Limit['op'], value: number, to: number | undefined): number[] {
  const step = Number.isInteger(value) && (to === undefined || Number.isInteger(to)) ? 1 : 0.01;
  const near = (v: number) => [v - step, v, v + step].map((x) => Number(x.toFixed(2)));
  return op === 'range' && to !== undefined ? [...near(value), ...near(to)] : near(value);
}

type AddGap = (kind: GapKind, detail: string, question: string, conditionId?: string) => void;

function findGaps(conditions: Condition[], header: ReturnType<typeof storyHeader>): Gap[] {
  const gaps: Gap[] = [];
  const add: AddGap = (kind, detail, question, conditionId) =>
    gaps.push({
      kind,
      detail: clip(detail, 300),
      question: clip(question, 300),
      ...(conditionId ? { conditionId } : {}),
    });

  if (conditions.length === 0)
    add(
      'no-criteria',
      'The story has no acceptance criteria.',
      'What must be true for this story to be done?',
    );
  if ((header.asA || header.iWant) && !header.soThat)
    add(
      'no-value',
      'The story does not say why ("so that ...").',
      'What does the user get from this, so tests can check it?',
    );
  for (const c of conditions) conditionGaps(c, add);
  if (conditions.length > 0 && !conditions.some((c) => NEGATIVE.test([c.text, ...c.outcome].join(' '))))
    add(
      'no-negative-path',
      'No condition says what happens when the input is wrong or the action fails.',
      'What should happen when the input is invalid or the action fails?',
    );
  return gaps.slice(0, 50);
}

function conditionGaps(c: Condition, add: AddGap): void {
  const all = [c.text, ...c.given, ...c.when, ...c.outcome].join(' ');
  const open = OPEN.test(all);
  if (c.kind === 'given-when-then' && c.outcome.length === 0)
    add(
      'no-outcome',
      `${c.id} has steps but no outcome (no "Then").`,
      `In ${c.id}, what should the user see afterwards?`,
      c.id,
    );
  if (c.kind === 'note' && !open)
    add(
      'no-outcome',
      `${c.id} states no rule or outcome a test can check.`,
      `In ${c.id}, what exactly should happen?`,
      c.id,
    );
  const vague = VAGUE.exec(all)?.[1];
  if (vague)
    add(
      'vague',
      `${c.id} says "${vague}", which a test cannot measure.`,
      `In ${c.id}, what counts as "${vague}"? A number or an exact result would do.`,
      c.id,
    );
  if (open)
    add('open-item', `${c.id} is marked as not decided yet.`, `What is the decision on ${c.id}?`, c.id);
  if (/\band\/or\b/i.test(all))
    add('ambiguous', `${c.id} says "and/or".`, `In ${c.id}, is it both, either, or one of them only?`, c.id);
  if (OVER_LIMIT_OUTCOME.test(all)) return;
  for (const l of c.limits.filter((l) => l.op !== 'within' && l.op !== 'exact'))
    add(
      'over-limit',
      `${c.id} sets a limit (${l.text}) but not what happens outside it.`,
      `In ${c.id}, what should happen when someone goes ${outside(l)}?`,
      c.id,
    );
}

/** Where a limit is broken: below a minimum, past a maximum, either side of a range. */
function outside(l: Limit): string {
  const unit = l.unit ? ` ${l.unit}` : '';
  if (l.op === 'min') return `below ${l.value}${unit}`;
  if (l.op === 'range') return `below ${l.value} or above ${l.to}${unit}`;
  return `past ${l.value}${unit}`;
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}
