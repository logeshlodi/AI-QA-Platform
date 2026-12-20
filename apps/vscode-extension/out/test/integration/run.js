"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const node_zlib_1 = __importDefault(require("node:zlib"));
const test_electron_1 = require("@vscode/test-electron");
/**
 * Runs the integration suite in a real VS Code (downloaded by @vscode/test-electron, cached in
 * .vscode-test), with the extension loaded from the unpacked .vsix, so what is tested is what ships.
 * AIQA_VSCODE_VERSION picks the VS Code version: stable by default, or the oldest one supported.
 */
const ROOT = node_path_1.default.resolve(__dirname, '..', '..', '..');
/** The entries of a zip, inflated: enough to unpack our own .vsix. */
function unzip(file) {
    const buf = node_fs_1.default.readFileSync(file);
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    const entries = [];
    for (let i = 0; i < count; i++) {
        const method = buf.readUInt16LE(at + 10);
        const size = buf.readUInt32LE(at + 20);
        const nameLength = buf.readUInt16LE(at + 28);
        const extra = buf.readUInt16LE(at + 30);
        const comment = buf.readUInt16LE(at + 32);
        const local = buf.readUInt32LE(at + 42);
        const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const raw = buf.subarray(start, start + size);
        entries.push({ name, data: method === 8 ? node_zlib_1.default.inflateRawSync(raw) : raw });
        at += 46 + nameLength + extra + comment;
    }
    return entries;
}
async function main() {
    const manifest = JSON.parse(node_fs_1.default.readFileSync(node_path_1.default.join(ROOT, 'package.json'), 'utf8'));
    const vsix = node_path_1.default.join(ROOT, 'dist', `${manifest.name}-${manifest.version}.vsix`);
    if (!node_fs_1.default.existsSync(vsix))
        throw new Error(`${vsix} is missing: run \`pnpm package\` first.`);
    const work = node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'aiqa-vscode-'));
    const unpacked = node_path_1.default.join(work, 'vsix');
    for (const { name, data } of unzip(vsix)) {
        if (!name.startsWith('extension/'))
            continue;
        const target = node_path_1.default.join(unpacked, ...name.slice('extension/'.length).split('/'));
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(target), { recursive: true });
        node_fs_1.default.writeFileSync(target, data);
    }
    // A copy, since the heal test edits a page object.
    const workspace = node_path_1.default.join(work, 'workspace');
    node_fs_1.default.cpSync(node_path_1.default.join(ROOT, 'test', 'fixtures', 'workspace'), workspace, { recursive: true });
    // The commands' settings are machine-scoped, so they go in the user settings, not the workspace's.
    const userData = node_path_1.default.join(work, 'user-data');
    node_fs_1.default.mkdirSync(node_path_1.default.join(userData, 'User'), { recursive: true });
    node_fs_1.default.writeFileSync(node_path_1.default.join(userData, 'User', 'settings.json'), JSON.stringify({
        'aiqa.mcp.command': process.execPath,
        'aiqa.mcp.args': [node_path_1.default.join(ROOT, 'test', 'fixtures', 'fake-mcp.mjs')],
    }));
    await (0, test_electron_1.runTests)({
        version: process.env.AIQA_VSCODE_VERSION || 'stable',
        extensionDevelopmentPath: unpacked,
        extensionTestsPath: node_path_1.default.join(ROOT, 'out', 'test', 'integration', 'suite', 'index.js'),
        launchArgs: [
            workspace,
            '--disable-extensions',
            '--disable-workspace-trust',
            `--user-data-dir=${userData}`,
        ],
    });
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
//# sourceMappingURL=run.js.map