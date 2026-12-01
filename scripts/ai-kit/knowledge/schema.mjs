// One record of domain knowledge: a fact about the system, where it is in the code, and when it was
// last checked. Records are JSON lines in memories/repo/domain/<kind>.jsonl; the scanner writes the
// ones it can find mechanically (origin "scan"), people and assistants add the rest (origin "manual").
import { z } from 'zod';

export const KINDS = [
  'service-boundary',
  'endpoint',
  'topic',
  'event-schema',
  'data-model',
  'business-rule',
  'glossary',
  'config-flag',
  'state-machine',
  'permission',
  'integration',
  'scheduled-job',
  'pattern',
];

export const record = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'lower-case words joined by dots and dashes'),
    kind: z.enum(KINDS),
    name: z.string().min(1),
    summary: z.string().min(1).max(400),
    service: z.string().min(1),
    source: z.object({ file: z.string().min(1), line: z.number().int().positive() }),
    details: z.record(z.string(), z.unknown()).default({}),
    origin: z.enum(['scan', 'manual']).default('manual'),
    updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date, YYYY-MM-DD'),
  })
  .strict();

export const DOMAIN_DIR = 'memories/repo/domain';
