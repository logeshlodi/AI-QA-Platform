import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

/**
 * A small MCP client over stdio (newline-delimited JSON-RPC), enough to call the platform's tools.
 * It has no dependencies, so the extension ships as its own compiled files. What the tools return
 * is test-run data: it is shown to the person and never acted on as an instruction.
 */
export interface McpOptions {
  command: string;
  args: readonly string[];
  cwd: string;
  /** Per request. Triage with a model can take a while. */
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export const PROTOCOL_VERSION = '2025-06-18';

export class McpClient {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private buffer = '';
  private stderr = '';

  constructor(private readonly options: McpOptions) {}

  async start(): Promise<void> {
    // No shell: the command and its arguments go to the program as they are.
    const child = spawn(this.options.command, [...this.options.args], {
      cwd: this.options.cwd,
      env: this.options.env ?? process.env,
      stdio: 'pipe',
      shell: process.platform === 'win32' && !/\.(exe|com)$/i.test(this.options.command),
      windowsHide: true,
    });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onData(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    const failAll = (error: Error) => {
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(error);
        this.pending.delete(id);
      }
    };
    child.on('error', (e) => failAll(new Error(`Could not start "${this.options.command}": ${e.message}`)));
    child.on('exit', (code) =>
      failAll(
        new Error(
          [`The MCP server stopped (exit code ${code}).`, this.stderr.trim()].filter(Boolean).join('\n'),
        ),
      ),
    );
    await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'aiqa-vscode', version: '0.1.0' },
    });
    this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  /** Calls a tool and returns its structured result (or the JSON in its text). Throws on a tool error. */
  async callTool<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const result = (await this.request('tools/call', { name, arguments: args })) as {
      isError?: boolean;
      structuredContent?: T;
      content?: { type: string; text?: string }[];
    };
    const text = result.content?.find((c) => c.type === 'text')?.text ?? '';
    if (result.isError) throw new Error(`${name}: ${text || 'the tool failed'}`);
    if (result.structuredContent) return result.structuredContent;
    return JSON.parse(text) as T;
  }

  close(): void {
    this.child?.stdin.end();
    this.child?.kill();
    this.child = undefined;
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`The MCP server did not answer ${method} in time.`));
      }, this.options.timeoutMs ?? 120_000);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  private send(message: unknown): void {
    if (!this.child) throw new Error('The MCP server is not running.');
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      let message: { id?: number; result?: unknown; error?: { message: string } };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        continue; // not protocol: a stray line from a wrapper script
      }
      if (typeof message.id !== 'number') continue; // a notification or a request from the server
      const p = this.pending.get(message.id);
      if (!p) continue;
      clearTimeout(p.timer);
      this.pending.delete(message.id);
      if (message.error) p.reject(new Error(message.error.message));
      else p.resolve(message.result);
    }
  }
}

/** Starts the server, runs `work`, and stops the server again, whatever happens. */
export async function withMcp<T>(options: McpOptions, work: (client: McpClient) => Promise<T>): Promise<T> {
  const client = new McpClient(options);
  try {
    await client.start();
    return await work(client);
  } finally {
    client.close();
  }
}
