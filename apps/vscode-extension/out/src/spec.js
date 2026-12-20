"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.testLineAt = testLineAt;
exports.configDirFor = configDirFor;
exports.testRunFor = testRunFor;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
/**
 * Which test the cursor is in, and how Playwright runs it. No VS Code API here, so the rules are
 * unit-tested without an editor.
 */
/** A line that declares a test or a group: test(, test.only(, test.describe(, test.describe.serial(, it(. */
const DECLARATION = /^\s*(?:test|it)(?:\.(?:only|skip|fixme|fail|slow|describe)(?:\.(?:only|skip|serial|parallel|fixme))?)?\s*\(/;
/**
 * The 1-based line of the nearest test (or describe) declared at or above the cursor, which is what
 * Playwright's `file:line` selects; undefined when the cursor is above every test (run the file).
 */
function testLineAt(text, cursorLine) {
    const lines = text.split(/\r?\n/);
    for (let i = Math.min(cursorLine, lines.length - 1); i >= 0; i--)
        if (DECLARATION.test(lines[i]))
            return i + 1;
    return undefined;
}
const CONFIGS = [
    'playwright.config.ts',
    'playwright.config.mts',
    'playwright.config.js',
    'playwright.config.mjs',
];
/** The folder of the playwright.config nearest the file, never above the workspace folder. */
function configDirFor(file, workspace, exists = node_fs_1.default.existsSync) {
    const root = node_path_1.default.resolve(workspace);
    for (let dir = node_path_1.default.dirname(node_path_1.default.resolve(file));; dir = node_path_1.default.dirname(dir)) {
        if (CONFIGS.some((c) => exists(node_path_1.default.join(dir, c))))
            return dir;
        if (dir === root || node_path_1.default.dirname(dir) === dir || !dir.startsWith(root))
            return undefined;
    }
}
/** Characters a path may hold here: anything else would need shell quoting we would rather not guess. */
const SAFE_PATH = /^[\w./@+-]+$/;
/** The terminal command that runs the test at the cursor, or the reason there is none. */
function testRunFor(file, text, cursorLine, workspace, command, exists = node_fs_1.default.existsSync) {
    const cwd = configDirFor(file, workspace, exists);
    if (!cwd)
        return { problem: 'No playwright.config file was found in this folder or above it.' };
    const rel = node_path_1.default.relative(cwd, file).split(node_path_1.default.sep).join('/');
    if (!SAFE_PATH.test(rel))
        return {
            problem: `The path ${rel} has characters the terminal would need quoted; run it from the Testing view.`,
        };
    const line = testLineAt(text, cursorLine);
    const target = line ? `${rel}:${line}` : rel;
    return { cwd, commandLine: `${command.trim()} ${target}` };
}
//# sourceMappingURL=spec.js.map