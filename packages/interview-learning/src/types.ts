/** The quiz topics: one per stop on the learning path, plus Level 0 and TypeScript (docs/learning/README.md). */
export const TOPICS = [
  'foundations',
  'typescript',
  'framework',
  'locators',
  'waiting',
  'network',
  'api',
  'data',
  'ai',
  'performance',
  'contracts',
  'security',
  'platform',
  'rag',
  'agents',
  'integrations',
  'portfolio',
] as const;
export type Topic = (typeof TOPICS)[number];

/**
 * beginner: new to testing or code. intermediate: any automation role. advanced: SDET or lead.
 * architect: designing the platform. principal: setting quality strategy across teams.
 */
export const LEVELS = ['beginner', 'intermediate', 'advanced', 'architect', 'principal'] as const;
export type Level = (typeof LEVELS)[number];

/** What a question asks for: an idea, a situation, a design, code, or finding a cause. */
export const KINDS = ['concept', 'scenario', 'system-design', 'coding', 'debugging'] as const;
export type Kind = (typeof KINDS)[number];

export interface Question {
  /** Stable id, `<topic>-<n>`, so a score can be recorded against it. */
  id: string;
  topic: Topic;
  level: Level;
  kind: Kind;
  question: string;
  /** The points a strong answer covers, in the order you would say them. */
  outline: string[];
  /** Repository-relative paths that show the answer in working code or a decision record. */
  files: string[];
  /** A break-it lab that practises it, e.g. "04-missing-await". */
  lab?: string;
}
