// Unit tests for the extension's MCP client: starting a server, calling its tools, and saying when
// it cannot start.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { withMcp } from '../../src/mcp';

const FAKE = path.resolve(__dirname, '..', 'fixtures', 'fake-mcp.mjs');
const REPO = path.resolve(__dirname, '..', '..', '..', '..');

describe("the extension's MCP client", () => {
  it('starts a server, calls its tools and stops it', async () => {
    const out = await withMcp({ command: process.execPath, args: [FAKE], cwd: REPO }, async (mcp) => [
      await mcp.callTool<{ runs: unknown[] }>('list_runs'),
      await mcp.callTool('nope').catch((e: Error) => e.message),
    ]);
    expect((out[0] as { runs: unknown[] }).runs).toHaveLength(2);
    expect(out[1]).toBe('nope: unknown tool nope');
  });

  it('says plainly when the server cannot start or stops', async () => {
    await expect(
      withMcp({ command: 'aiqa-no-such-program', args: [], cwd: REPO }, async () => 1),
    ).rejects.toThrow(/Could not start "aiqa-no-such-program"|stopped/);
    await expect(
      withMcp(
        {
          command: process.execPath,
          args: ['-e', 'process.stderr.write("boom"); process.exit(3)'],
          cwd: REPO,
        },
        async () => 1,
      ),
    ).rejects.toThrow(/exit code 3[\s\S]*boom/);
  });

  // The real server, started the way the extension starts it by default (`pnpm -s mcp`, here through
  // tsx directly): proves the client speaks the protocol of the server it ships beside.
  it("speaks to the platform's own MCP server", async () => {
    const tsx = path.join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const tools = await withMcp(
      {
        command: process.execPath,
        args: [tsx, path.join(REPO, 'packages/mcp-server/src/bin.ts')],
        cwd: REPO,
      },
      async (mcp) => ({
        runs: await mcp.callTool<{ runs: unknown[] }>('list_runs', { limit: 1 }),
        heals: await mcp.callTool<{ proposals: unknown[] }>('propose_heal'),
      }),
    );
    expect(Array.isArray(tools.runs.runs)).toBe(true);
    expect(Array.isArray(tools.heals.proposals)).toBe(true);
  }, 60_000);
});
