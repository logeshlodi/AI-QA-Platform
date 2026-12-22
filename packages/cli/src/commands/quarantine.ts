// aiqa quarantine: prints the tests in quarantine and how close each is to being released.
import type { QuarantineReview } from '@aiqa/ai-agents';
import type { QuarantinedTest } from '@aiqa/shared';

export function formatQuarantine(tests: QuarantinedTest[], reviews?: QuarantineReview[]): string {
  if (!tests.length) return 'No tests in quarantine.';
  const lines = tests.map((t) => {
    const r = reviews?.find((x) => x.test === t);
    const progress = r
      ? `  ${r.greenInARow}/${t.releaseAfter} green in a row${r.release ? ' → release' : ''}`
      : '';
    return `- [${t.suite}] ${t.title}${t.file ? ` (${t.file})` : ''}\n    since ${t.since.slice(0, 10)}, by ${t.addedBy}: ${t.reason}${progress}`;
  });
  return `${tests.length} test(s) in quarantine:\n${lines.join('\n')}`;
}
