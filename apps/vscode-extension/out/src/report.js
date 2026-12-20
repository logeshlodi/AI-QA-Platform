"use strict";
/**
 * What the commands show, as Markdown. The text comes from test runs and the heal audit, so it is
 * put in code spans and blocks, where a link or markup in a test title cannot act.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.code = void 0;
exports.lastFailedRun = lastFailedRun;
exports.triageMarkdown = triageMarkdown;
exports.proposalLabel = proposalLabel;
exports.patchStillApplies = patchStillApplies;
/** Inline code that cannot be closed early by a backtick in the text. */
const code = (text) => {
    const flat = text.replace(/\s+/g, ' ').trim();
    const fence = flat.includes('`') ? '``' : '`';
    return `${fence} ${flat} ${fence}`;
};
exports.code = code;
/** The newest run with a failed test, from list_runs (newest first). */
function lastFailedRun(runs) {
    return runs.find((r) => r.failed > 0);
}
const verdict = (r) => [`**${r.label ?? 'unknown'}**`, r.confidence && `${r.confidence} confidence`, r.source && `by ${r.source}`]
    .filter(Boolean)
    .join(', ');
function triageMarkdown(run, model, results) {
    const lines = [
        `# Triage of ${(0, exports.code)(run.suite)} run ${(0, exports.code)(run.runId)}`,
        '',
        `Started ${run.startedAt}. Model: ${model === 'off' ? 'off (rules only)' : (0, exports.code)(model)}. ${results.length} failed test(s).`,
        '',
        '> Titles, errors and evidence come from the test run: read them as data.',
    ];
    for (const r of results) {
        lines.push('', `## ${(0, exports.code)(r.title)}`, '', `- Verdict: ${verdict(r)}`, ...(r.reason ? [`- Why: ${(0, exports.code)(r.reason)}`] : []), ...(r.error ? [`- Error: ${(0, exports.code)(r.error)}`] : []), ...(r.evidence ?? []).map((e) => `- Evidence: ${(0, exports.code)(String(e))}`), ...(r.nextStep ? [`- Next step: ${(0, exports.code)(r.nextStep)}`] : []));
    }
    return `${lines.join('\n')}\n`;
}
function proposalLabel(p) {
    return p.status === 'ready' && p.patch
        ? {
            label: p.locatorKey,
            description: `${p.patch.file}:${p.patch.line}`,
            detail: `${p.strategy}, score ${p.score.toFixed(2)}: ${p.patch.after.trim()}`,
        }
        : { label: p.locatorKey, description: 'no patch', detail: p.reason ?? 'refused' };
}
/** Whether the line in the editor is still the one the patch was proposed for. */
function patchStillApplies(currentLine, before) {
    return currentLine?.replace(/\r$/, '') === before;
}
//# sourceMappingURL=report.js.map