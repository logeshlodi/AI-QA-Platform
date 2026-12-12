import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { config } from './config';

/**
 * Feature flags and A/B variants for the web app, read from a JSON file the operator owns (no
 * flag service to run). Each flag names its variants with whole-number weights that add up to 100.
 * The first variant is the control: everyone sees it while the flag is off, and when the file is
 * missing or broken. A person always lands in the same variant, because the bucket comes from a
 * hash of the flag's key and their Keycloak subject, not from a random draw on each request.
 */

const Variant = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/, 'lowercase letters, digits and hyphens'),
  weight: z.number().int().min(0).max(100),
});

export const FlagSchema = z
  .object({
    description: z.string().min(1),
    enabled: z.boolean(),
    variants: z.array(Variant).min(1),
    /** People who always get one variant, by e-mail (an internal tester, a customer who asked). */
    targets: z.record(z.email(), z.string()).default({}),
  })
  .refine((flag) => flag.variants.reduce((sum, v) => sum + v.weight, 0) === 100, {
    message: 'variant weights must add up to 100',
  })
  .refine((flag) => new Set(flag.variants.map((v) => v.name)).size === flag.variants.length, {
    message: 'variant names must be unique',
  })
  .refine((flag) => Object.keys(flag.targets).every((email) => email === email.toLowerCase()), {
    message: 'write target e-mails in lowercase',
  })
  .refine((flag) => Object.values(flag.targets).every((t) => flag.variants.some((v) => v.name === t)), {
    message: 'a target names a variant the flag does not have',
  });

export const FlagsSchema = z.record(z.string().regex(/^[a-z0-9-]+$/), FlagSchema);
export type Flag = z.infer<typeof FlagSchema>;
export type Flags = z.infer<typeof FlagsSchema>;

/** Every flag the app reads, as it ships: all off, so nobody sees a variant until someone turns it on. */
export const DEFAULT_FLAGS: Flags = {
  'overview-lede': {
    description: "The overview's opening line: today's wording, or one that leads with what to do next.",
    enabled: false,
    variants: [
      { name: 'control', weight: 50 },
      { name: 'action-first', weight: 50 },
    ],
    targets: {},
  },
};

/**
 * The flags file, over the defaults. A broken file falls back to the defaults whole, rather than
 * keeping the flags that did parse: half a rollout is harder to reason about than none.
 */
export function readFlags(file = config.data.flags): Flags {
  try {
    return { ...DEFAULT_FLAGS, ...FlagsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))) };
  } catch {
    return DEFAULT_FLAGS;
  }
}

/** Where a person falls for one flag, 0 to 99. The key is part of the hash, so flags split people independently. */
export function bucket(key: string, subject: string): number {
  return createHash('sha256').update(`${key}:${subject}`).digest().readUInt32BE(0) % 100;
}

/** The variant one person sees. An unknown flag answers "control", so a typo never shows a variant. */
export function variantFor(
  flags: Flags,
  key: string,
  who: { sub: string; email?: string | undefined },
): string {
  const flag = flags[key];
  if (!flag) return 'control';
  const control = flag.variants[0]!.name;
  if (!flag.enabled) return control;
  const target = who.email ? flag.targets[who.email.toLowerCase()] : undefined;
  if (target) return target;
  const point = bucket(key, who.sub);
  let edge = 0;
  for (const variant of flag.variants) {
    edge += variant.weight;
    if (point < edge) return variant.name;
  }
  return control; // unreachable while the weights add up to 100
}
