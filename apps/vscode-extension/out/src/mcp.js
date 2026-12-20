"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.McpClient = exports.PROTOCOL_VERSION = void 0;
exports.withMcp = withMcp;
const node_child_process_1 = require("node:child_process");
exports.PROTOCOL_VERSION = '2025-06-18';
class McpClient {
    options;
    child;
    nextId = 1;
    pending = new Map();
    buffer = '';
    stderr = '';
    constructor(options) {
        this.options = options;
    }
    async start() {
        // No shell: the command and its arguments go to the program as they are.
        const child = (0, node_child_process_1.spawn)(this.options.command, [...this.options.args], {
            cwd: this.options.cwd,
            env: this.options.env ?? process.env,
            stdio: 'pipe',
            shell: process.platform === 'win32' && !/\.(exe|com)$/i.test(this.options.command),
            windowsHide: true,
        });
        this.child = child;
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => this.onData(chunk));
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => {
            this.stderr = (this.stderr + chunk).slice(-4000);
        });
        const failAll = (error) => {
            for (const [id, p] of this.pending) {
                clearTimeout(p.timer);
                p.reject(error);
                this.pending.delete(id);
            }
        };
        child.on('error', (e) => failAll(new Error(`Could not start "${this.options.command}": ${e.message}`)));
        child.on('exit', (code) => failAll(new Error([`The MCP server stopped (exit code ${code}).`, this.stderr.trim()].filter(Boolean).join('\n'))));
        await this.request('initialize', {
            protocolVersion: exports.PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'aiqa-vscode', version: '0.1.0' },
        });
        this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    }
    /** Calls a tool and returns its structured result (or the JSON in its text). Throws on a tool error. */
    async callTool(name, args = {}) {
        const result = (await this.request('tools/call', { name, arguments: args }));
        const text = result.content?.find((c) => c.type === 'text')?.text ?? '';
        if (result.isError)
            throw new Error(`${name}: ${text || 'the tool failed'}`);
        if (result.structuredContent)
            return result.structuredContent;
        return JSON.parse(text);
    }
    close() {
        this.child?.stdin.end();
        this.child?.kill();
        this.child = undefined;
    }
    request(method, params) {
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
    send(message) {
        if (!this.child)
            throw new Error('The MCP server is not running.');
        this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }
    onData(chunk) {
        this.buffer += chunk;
        let newline;
        while ((newline = this.buffer.indexOf('\n')) >= 0) {
            const line = this.buffer.slice(0, newline).trim();
            this.buffer = this.buffer.slice(newline + 1);
            if (!line)
                continue;
            let message;
            try {
                message = JSON.parse(line);
            }
            catch {
                continue; // not protocol: a stray line from a wrapper script
            }
            if (typeof message.id !== 'number')
                continue; // a notification or a request from the server
            const p = this.pending.get(message.id);
            if (!p)
                continue;
            clearTimeout(p.timer);
            this.pending.delete(message.id);
            if (message.error)
                p.reject(new Error(message.error.message));
            else
                p.resolve(message.result);
        }
    }
}
exports.McpClient = McpClient;
/** Starts the server, runs `work`, and stops the server again, whatever happens. */
async function withMcp(options, work) {
    const client = new McpClient(options);
    try {
        await client.start();
        return await work(client);
    }
    finally {
        client.close();
    }
}
//# sourceMappingURL=mcp.js.map