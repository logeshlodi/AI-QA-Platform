// The skill card: what a skill is for, what it needs and gives, how it fits with the others, and how
// to tell it worked. One `skill-card.yaml` per skill, next to its SKILL.md; `validate.mjs` checks every
// card against this schema and against the files it names.
import { z } from 'zod';

const skillName = z.string().regex(/^[a-z][a-z0-9-]{2,63}$/, 'kebab-case, 3 to 64 characters');

export const skillCard = z
  .object({
    schemaVersion: z.literal(1),
    name: skillName,
    title: z.string().min(3),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, 'semantic version, e.g. 1.0.0'),
    status: z.enum(['stable', 'beta', 'experimental']),
    summary: z.string().min(20).max(300),
    discovery: z.object({
      tags: z.array(z.string()).min(1),
      triggers: z.array(z.string()).min(1).describe('what a person says when they need this skill'),
      notFor: z.array(z.string()).default([]).describe('requests that look similar but belong elsewhere'),
    }),
    inputs: z.array(z.object({ name: z.string(), required: z.boolean(), description: z.string() })).min(1),
    outputs: z
      .array(
        z.object({
          name: z.string(),
          format: z.enum(['markdown', 'json', 'jsonl', 'typescript', 'text', 'patch']),
          description: z.string(),
          schema: z.string().optional().describe('path, relative to the skill folder, of a JSON schema'),
        }),
      )
      .min(1),
    workflow: z
      .object({
        before: z.array(skillName).default([]),
        after: z.array(skillName).default([]),
        related: z.array(skillName).default([]),
      })
      .default({ before: [], after: [], related: [] }),
    execution: z.object({
      mode: z.enum(['read-only', 'writes-files', 'runs-commands']),
      tools: z.array(z.enum(['read', 'search', 'edit', 'execute', 'todo', 'agent', 'web'])).min(1),
      scripts: z.array(z.string()).default([]).describe('repository-relative paths the skill runs'),
      timeBudgetMinutes: z.number().int().positive().max(240),
    }),
    qualityRules: z.array(z.string()).min(2),
    scenarios: z.array(z.object({ given: z.string(), expect: z.string() })).min(1),
    evals: z
      .object({ fixture: z.string(), expected: z.string() })
      .optional()
      .describe('paths relative to the skill folder: an input with planted issues, and what must be found'),
    inspiredBy: z.string().optional().describe('the sample pattern it came from; never copied content'),
  })
  .strict();
