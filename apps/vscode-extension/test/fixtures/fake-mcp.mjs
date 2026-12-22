#!/usr/bin/env node
// A stand-in for the platform's MCP server in the extension's tests: the same protocol (JSON-RPC,
// one message a line on stdio), fixed answers. The real server's own tests cover its tools.
import readline from 'node:readline';

const RESULTS = {
  list_runs: {
    runs: [
      { runId: 'ui-02', suite: 'ui', startedAt: '2026-12-19T09:00:00Z', failed: 0 },
      { runId: 'ui-01', suite: 'ui', startedAt: '2026-12-18T09:00:00Z', failed: 1 },
    ],
  },
  triage_failures: {
    model: 'off',
    results: [
      {
        testId: 't1',
        title: 'checkout › pays with a `card`',
        error: 'expect(locator).toHaveText(expected) failed',
        label: 'product',
        confidence: 'high',
        reason: 'The page showed a different total.',
        evidence: ['total was 0.00'],
        nextStep: 'File a bug with the trace.',
        source: 'rules',
      },
    ],
  },
  propose_heal: {
    note: 'A proposal only.',
    proposals: [
      {
        locatorKey: 'LoginPage.submit',
        testId: 't2',
        healedAt: '2026-12-18T09:00:00Z',
        strategy: 'role',
        score: 0.93,
        status: 'ready',
        patch: {
          locatorKey: 'LoginPage.submit',
          file: 'src/pages/login.page.ts',
          line: 4,
          before: "  readonly submit = this.page.locator('#login-button');",
          after: "  readonly submit = this.page.getByRole('button', { name: 'Login' });",
        },
        diff: "--- a/src/pages/login.page.ts\n+++ b/src/pages/login.page.ts\n@@ -4,1 +4,1 @@\n-  readonly submit = this.page.locator('#login-button');\n+  readonly submit = this.page.getByRole('button', { name: 'Login' });",
      },
      {
        locatorKey: 'MenuPage.logout',
        testId: 't3',
        healedAt: '2026-12-17T09:00:00Z',
        strategy: 'text',
        score: 0.8,
        status: 'refused',
        reason: 'The old locator appears 2 times; patch by hand.',
      },
    ],
  },
};

const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  if (m.method === 'initialize')
    return send({
      jsonrpc: '2.0',
      id: m.id,
      result: {
        protocolVersion: m.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'fake', version: '0' },
      },
    });
  if (m.method === 'tools/call') {
    const data = RESULTS[m.params.name];
    if (!data)
      return send({
        jsonrpc: '2.0',
        id: m.id,
        result: { isError: true, content: [{ type: 'text', text: `unknown tool ${m.params.name}` }] },
      });
    return send({
      jsonrpc: '2.0',
      id: m.id,
      result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data },
    });
  }
  send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
});
