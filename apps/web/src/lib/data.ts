// Read-only views of the platform's own data (runs, heals, flaky tests), shaped for the dashboard
// components.
import fs from 'node:fs';
import type { AgentRunRow, FlakyRow, HealRow, RunRow, TestRow, TrendPoint } from '@aiqa/dashboard';
import type { UsageRecord } from '@aiqa/ai-agents';
import {
  detectFlaky,
  openRunHistory,
  outcomesOf,
  productName,
  summarize,
  type StoredRun,
} from '@aiqa/reporting-engine';
// The store alone: the package index also loads the healing strategies and the AI engine.
import { createHealRepository } from '@aiqa/self-healing-engine/src/store/factory';
import type { HealEvent } from '@aiqa/self-healing-engine';
import { config } from './config';
import { shortLabel } from './labels';

/**
 * Read-only views of the platform's own data, mapped to the dashboard components' view models.
 * Nothing here writes: no history, heal store or log is created when it is missing.
 */

/** Recorded runs, newest first. */
export function loadRuns(limit = 200): StoredRun[] {
  const repo = openRunHistory(config.data.historyDir);
  try {
    return repo.listRuns(limit).reverse();
  } finally {
    repo.close();
  }
}

/** A ?product= value, when it is a product name; anything else is ignored, never echoed. */
export function productParam(value: string | undefined): string | undefined {
  try {
    return productName(value);
  } catch {
    return undefined;
  }
}

export function toRunRow(stored: StoredRun): RunRow {
  const s = summarize(stored);
  return {
    id: s.runId,
    suite: s.suite,
    startedAt: s.startedAt,
    environment: stored.run.environment,
    passed: s.passed,
    failed: s.failed,
    flaky: s.flaky,
    skipped: s.skipped,
    durationMs: s.durationMs,
  };
}

export function toTestRows(stored: StoredRun): TestRow[] {
  return outcomesOf(stored.results).map((o) => ({
    id: `${o.testId}:${o.project}`,
    title: o.title,
    file: o.file,
    project: o.project,
    status: o.outcome,
    durationMs: o.durationMs,
    retries: o.attempts - 1,
    error: o.errorMessage,
  }));
}

export const suitesOf = (runs: StoredRun[]) =>
  [...new Set(runs.map((r) => r.run.suite))].sort((a, b) => a.localeCompare(b));

/** Pass rate and duration of one suite's runs, oldest first. */
export function suiteTrends(
  runs: StoredRun[],
  suite: string,
  last = 20,
): { passRate: TrendPoint[]; duration: TrendPoint[] } {
  const ofSuite = runs
    .filter((r) => r.run.suite === suite)
    .slice(0, last)
    .reverse()
    .map((run) => summarize(run));
  return {
    passRate: ofSuite.map((s) => ({ label: shortLabel(s.startedAt), value: s.passRate })),
    duration: ofSuite.map((s) => ({
      label: shortLabel(s.startedAt),
      value: Math.round(s.durationMs / 100) / 10,
    })),
  };
}

export function flakyRows(runs: StoredRun[]): FlakyRow[] {
  return detectFlaky(runs).map((f) => {
    const lastRun = runs.find((r) => r.results.some((x) => x.testId === f.testId));
    return {
      testId: `${f.testId}:${f.project}`,
      title: f.title,
      file: f.file,
      flakyRuns: Math.min(f.runs, f.flips + f.retriedPasses),
      runs: f.runs,
      lastSeen: lastRun?.run.startedAt ?? '',
    };
  });
}

/** Heal events as stored, newest first. */
export function loadHealEvents(): HealEvent[] {
  if (!fs.existsSync(config.data.healDir)) return [];
  const repo = createHealRepository(config.data.healDir);
  try {
    return repo.listEvents().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } finally {
    repo.close();
  }
}

export const loadHeals = (): HealRow[] => loadHealEvents().map((event) => toHealRow(event));

export function toHealRow(e: HealEvent, i = 0): HealRow {
  return {
    id: `${e.createdAt}:${e.locatorKey}:${i}`,
    locatorKey: e.locatorKey,
    original: e.failedSelector,
    healed: e.outcome === 'healed' ? (e.suggestion ?? e.healedSelector ?? '') : (e.suggestion ?? ''),
    score: e.score,
    outcome: e.outcome === 'healed' ? 'healed' : e.suggestion ? 'suggested' : 'rejected',
    at: e.createdAt,
    suggestion: `${e.strategy} strategy`,
  };
}

interface LoggedAgentRun {
  id: string;
  agent: string;
  startedAt: string;
  durationMs: number;
  model: string;
  source: 'model' | 'rules';
  fallbackReason?: string;
  toolCalls?: unknown[];
}

/** Every model call in the agent run log that recorded its tokens, for the cost section (I7). */
export function loadAgentUsage(): UsageRecord[] {
  if (!fs.existsSync(config.data.agentLog)) return [];
  const records: UsageRecord[] = [];
  for (const line of fs.readFileSync(config.data.agentLog, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as UsageRecord;
      if (r.tokens) records.push(r);
    } catch {
      // a run killed mid-write
    }
  }
  return records;
}

/** The agent run log (JSON lines), newest first. A torn last line is skipped. */
export function loadAgentRuns(limit = 100): AgentRunRow[] {
  if (!fs.existsSync(config.data.agentLog)) return [];
  const rows: AgentRunRow[] = [];
  for (const line of fs.readFileSync(config.data.agentLog, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as LoggedAgentRun;
      rows.push({
        id: r.id,
        agent: r.agent,
        model: r.model,
        source: r.source,
        startedAt: r.startedAt,
        durationMs: r.durationMs,
        toolCalls: r.toolCalls?.length ?? 0,
        fallbackReason: r.fallbackReason,
      });
    } catch {
      // a run killed mid-write
    }
  }
  return rows.reverse().slice(0, limit);
}
