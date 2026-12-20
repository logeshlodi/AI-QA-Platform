"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.run = run;
const strict_1 = __importDefault(require("node:assert/strict"));
const vscode = __importStar(require("vscode"));
/** Runs inside VS Code's extension host. No test framework: a list of checks, run in order. */
const checks = [];
const check = (name, fn) => checks.push([name, fn]);
const root = () => vscode.workspace.workspaceFolders[0].uri;
const open = (rel) => vscode.window.showTextDocument(vscode.Uri.joinPath(root(), rel));
function api() {
    const ext = vscode.extensions.getExtension('logeshlodi.aiqa-vscode');
    strict_1.default.ok(ext, 'the extension is installed');
    return ext.activate();
}
check('its three commands are registered', async () => {
    await api();
    const commands = await vscode.commands.getCommands(true);
    for (const c of ['aiqa.runTestAtCursor', 'aiqa.triageLastFailure', 'aiqa.proposeHeal'])
        strict_1.default.ok(commands.includes(c), c);
});
check('runs the test under the cursor by its file and line', async () => {
    const editor = await open('tests/example.spec.ts');
    // Inside the second test (line 9), on its second line.
    editor.selection = new vscode.Selection(10, 4, 10, 4);
    const run = (await vscode.commands.executeCommand('aiqa.runTestAtCursor', { dryRun: true }));
    strict_1.default.equal(run.commandLine, 'npx playwright test tests/example.spec.ts:9');
    strict_1.default.equal(vscode.Uri.file(run.cwd).fsPath, root().fsPath);
    // Above every test: the whole file.
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    const whole = (await vscode.commands.executeCommand('aiqa.runTestAtCursor', { dryRun: true }));
    strict_1.default.equal(whole.commandLine, 'npx playwright test tests/example.spec.ts');
});
check('triages the newest failed run through the MCP server and shows it', async () => {
    const markdown = (await vscode.commands.executeCommand('aiqa.triageLastFailure'));
    strict_1.default.match(markdown, /run ` ui-01 `/); // the newest run with a failure, not the newest run
    strict_1.default.match(markdown, /Verdict: \*\*product\*\*, high confidence, by rules/);
    // A backtick in a test title cannot close the code span it is shown in.
    strict_1.default.match(markdown, /`` checkout › pays with a `card` ``/);
    strict_1.default.equal(vscode.window.activeTextEditor?.document.languageId, 'markdown');
});
const ready = (items) => Promise.resolve(items.find((p) => p.status === 'ready'));
const lineThree = async () => (await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root(), 'src/pages/login.page.ts'))).lineAt(2)
    .text;
check('a declined heal changes nothing', async () => {
    const a = await api();
    a.setPicker(ready);
    let asked = '';
    a.setApprover(async (question) => {
        asked = question;
        return false;
    });
    strict_1.default.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'declined');
    strict_1.default.equal(asked, 'Apply the heal for LoginPage.submit to src/pages/login.page.ts:3?');
    strict_1.default.equal(await lineThree(), "  readonly submit = this.page.locator('#login-button');");
});
check('an approved heal changes that one line, in the editor', async () => {
    const a = await api();
    a.setPicker(ready);
    a.setApprover(async () => true);
    strict_1.default.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'applied');
    strict_1.default.equal(await lineThree(), "  readonly submit = this.page.getByRole('button', { name: 'Login' });");
    // Not saved: the person saves, or undoes it.
    strict_1.default.equal(vscode.window.activeTextEditor?.document.isDirty, true);
});
check('a heal whose line changed since is refused, approved or not', async () => {
    const a = await api();
    let asked = false;
    a.setPicker(ready);
    a.setApprover(async () => (asked = true));
    strict_1.default.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'changed');
    strict_1.default.equal(asked, false);
});
check('a heal with no patch is shown with its reason and never asked about', async () => {
    const a = await api();
    a.setPicker((items) => Promise.resolve(items.find((p) => p.status === 'refused')));
    a.setApprover(async () => strict_1.default.fail('no question for a refused heal'));
    strict_1.default.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'refused');
});
async function run() {
    const failures = [];
    for (const [name, fn] of checks) {
        try {
            await fn();
            console.log(`  ✓ ${name}`);
        }
        catch (error) {
            failures.push(name);
            console.log(`  ✗ ${name}\n    ${String(error.stack ?? error)}`);
        }
    }
    console.log(`${checks.length - failures.length} passed, ${failures.length} failed`);
    if (failures.length)
        throw new Error(`${failures.length} integration check(s) failed: ${failures.join('; ')}`);
}
//# sourceMappingURL=index.js.map