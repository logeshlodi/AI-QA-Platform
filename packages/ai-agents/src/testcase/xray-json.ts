// Reads Xray's JSON: a test exported from Xray Cloud or Server, or the "testInfo" block of Xray's
// import format. Each has a key, a summary and steps of action, data and result; the shapes differ in
// where those sit, so each is checked by its own zod schema before it is read.
import { z } from 'zod';
import { clip, firstUrl, type TestCaseDraft } from './schema';

const text = z.string().max(5000).optional().nullable();
const xrayStep = z.object({
  action: text,
  data: text,
  result: text,
  expectedResult: text,
  fields: z.object({ Action: text, Data: text, 'Expected Result': text }).partial().optional(),
});
const xrayTest = z.object({
  key: z.string().max(80).optional(),
  testKey: z.string().max(80).optional(),
  issueKey: z.string().max(80).optional(),
  summary: text,
  fields: z
    .object({ summary: text, labels: z.array(z.string().max(80)).optional() })
    .partial()
    .optional(),
  precondition: text,
  preconditions: z
    .array(z.union([z.string().max(2000), z.object({ definition: text, summary: text })]))
    .optional(),
  labels: z.array(z.string().max(80)).optional(),
  steps: z.array(xrayStep).max(200).optional(),
  testInfo: z
    .object({
      summary: text,
      labels: z.array(z.string().max(80)).optional(),
      steps: z.array(xrayStep).max(200).optional(),
    })
    .optional(),
});
type XrayTest = z.infer<typeof xrayTest>;

const xrayFile = z.union([
  z.array(xrayTest).max(500),
  z.object({ tests: z.array(xrayTest).max(500) }),
  xrayTest,
]);

/** True when the JSON looks like Xray: a test, a list of tests or { tests: [...] }, each with steps. */
export function isXrayJson(value: unknown): boolean {
  const parsed = xrayFile.safeParse(value);
  if (!parsed.success) return false;
  const tests = toList(parsed.data);
  return tests.length > 0 && tests.every((t) => (t.steps ?? t.testInfo?.steps ?? []).length > 0);
}

function toList(v: z.infer<typeof xrayFile>): XrayTest[] {
  if (Array.isArray(v)) return v;
  if ('tests' in v && Array.isArray(v.tests)) return v.tests;
  return [v as XrayTest];
}

/** Reads every test in an Xray JSON document. Throws when the JSON is not one of Xray's shapes. */
export function readXrayJson(value: unknown, source: string): TestCaseDraft[] {
  const parsed = xrayFile.safeParse(value);
  if (!parsed.success)
    throw new Error(
      `${source} is JSON but not an Xray test export: ${parsed.error.issues[0]?.message ?? ''}`,
    );
  return toList(parsed.data).map((t, i) => {
    const key = t.testKey ?? t.key ?? t.issueKey;
    const summary = t.summary ?? t.fields?.summary ?? t.testInfo?.summary ?? key ?? `Xray test ${i + 1}`;
    const steps = (t.steps ?? t.testInfo?.steps ?? []).flatMap((s) => {
      const action = (s.action ?? s.fields?.Action ?? '').trim();
      const data = (s.data ?? s.fields?.Data ?? '').trim();
      const result = (s.result ?? s.expectedResult ?? s.fields?.['Expected Result'] ?? '').trim();
      return action ? [{ action, data, result }] : [];
    });
    const pre = [
      ...(t.precondition ? [t.precondition] : []),
      ...(t.preconditions ?? []).map((p) => (typeof p === 'string' ? p : (p.definition ?? p.summary ?? ''))),
    ].filter((p) => p.trim());
    const url = firstUrl([summary, ...steps.map((s) => `${s.action} ${s.data}`)].join('\n'));
    return {
      ...(key ? { id: key } : {}),
      title: clip(summary, 200),
      format: 'xray' as const,
      source,
      ...(url ? { url } : {}),
      preconditions: pre.map((p) => clip(p, 500)).slice(0, 20),
      steps: steps.slice(0, 50).map((s, j) => ({
        n: j + 1,
        action: clip(s.action, 500),
        ...(s.data ? { data: clip(s.data, 500) } : {}),
        expected: s.result ? [clip(s.result, 500)] : [],
      })),
      expected: [],
      tags: [...new Set([...(t.labels ?? []), ...(t.fields?.labels ?? []), ...(t.testInfo?.labels ?? [])])]
        .filter((l) => /^@?[\w.:-]{1,40}$/.test(l))
        .slice(0, 20),
      notes: [],
    };
  });
}
