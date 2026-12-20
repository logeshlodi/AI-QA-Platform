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
exports.activate = activate;
const node_path_1 = __importDefault(require("node:path"));
const vscode = __importStar(require("vscode"));
const mcp_1 = require("./mcp");
const report_1 = require("./report");
const spec_1 = require("./spec");
const askInModal = async (question, detail) => (await vscode.window.showWarningMessage(question, { modal: true, detail }, 'Apply')) === 'Apply';
function workspaceFolder(uri) {
    return (uri && vscode.workspace.getWorkspaceFolder(uri)) ?? vscode.workspace.workspaceFolders?.[0];
}
function mcpOptions(folder) {
    const config = vscode.workspace.getConfiguration('aiqa', folder.uri);
    return {
        command: config.get('mcp.command', 'pnpm'),
        args: config.get('mcp.args', ['-s', 'mcp']),
        cwd: folder.uri.fsPath,
    };
}
async function showMarkdown(markdown) {
    const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: markdown });
    await vscode.window.showTextDocument(doc, { preview: true });
}
function activate(context) {
    let approve = askInModal;
    let pick = async (items) => (await vscode.window.showQuickPick(items.map((p) => ({ ...(0, report_1.proposalLabel)(p), proposal: p })), { title: 'Heals the platform recorded', placeHolder: 'Pick a healed locator to see its patch' }))?.proposal;
    const output = vscode.window.createOutputChannel('AI-QA-Platform');
    context.subscriptions.push(output);
    /** The command line run, or undefined; with { dryRun: true } nothing is started (tests). */
    const runTestAtCursor = (options) => {
        const editor = vscode.window.activeTextEditor;
        if (!editor)
            return void vscode.window.showInformationMessage('Open a spec file first.');
        const folder = workspaceFolder(editor.document.uri);
        if (!folder)
            return void vscode.window.showInformationMessage('Open the spec in a workspace folder.');
        const command = vscode.workspace
            .getConfiguration('aiqa', folder.uri)
            .get('test.command', 'npx playwright test');
        const run = (0, spec_1.testRunFor)(editor.document.uri.fsPath, editor.document.getText(), editor.selection.active.line, folder.uri.fsPath, command);
        if ('problem' in run)
            return void vscode.window.showWarningMessage(run.problem);
        if (!options?.dryRun) {
            const terminal = vscode.window.createTerminal({ name: 'AI-QA test', cwd: run.cwd });
            terminal.show();
            terminal.sendText(run.commandLine);
        }
        return run;
    };
    const triageLastFailure = async () => {
        const folder = workspaceFolder(vscode.window.activeTextEditor?.document.uri);
        if (!folder)
            return void vscode.window.showInformationMessage('Open the AI-QA-Platform folder first.');
        try {
            const markdown = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Triaging the last failed run…' }, () => (0, mcp_1.withMcp)(mcpOptions(folder), async (mcp) => {
                const { runs } = await mcp.callTool('list_runs', { limit: 50 });
                const run = (0, report_1.lastFailedRun)(runs);
                if (!run)
                    return undefined;
                const { model, results } = await mcp.callTool('triage_failures', { runId: run.runId, limit: 10 });
                return (0, report_1.triageMarkdown)(run, model, results);
            }));
            if (!markdown)
                return void vscode.window.showInformationMessage('No recorded run has a failed test.');
            await showMarkdown(markdown);
            return markdown;
        }
        catch (error) {
            output.appendLine(String(error));
            void vscode.window.showErrorMessage(`Triage failed: ${error.message}`);
            return undefined;
        }
    };
    /** 'applied', 'declined', 'changed', 'refused' or 'none', for the tests; the person sees messages. */
    const proposeHeal = async () => {
        const folder = workspaceFolder(vscode.window.activeTextEditor?.document.uri);
        if (!folder)
            return (void vscode.window.showInformationMessage('Open the AI-QA-Platform folder first.'), 'none');
        let proposals;
        try {
            ({ proposals } = await (0, mcp_1.withMcp)(mcpOptions(folder), (mcp) => mcp.callTool('propose_heal', { limit: 20 })));
        }
        catch (error) {
            output.appendLine(String(error));
            void vscode.window.showErrorMessage(`Could not read the heals: ${error.message}`);
            return 'none';
        }
        if (proposals.length === 0) {
            void vscode.window.showInformationMessage('No healed locator is recorded yet.');
            return 'none';
        }
        const chosen = await pick(proposals);
        if (!chosen)
            return 'none';
        if (chosen.status !== 'ready' || !chosen.patch) {
            void vscode.window.showInformationMessage(`No patch for ${chosen.locatorKey}: ${chosen.reason ?? 'refused'}`);
            return 'refused';
        }
        const patch = chosen.patch;
        const uri = vscode.Uri.file(node_path_1.default.join(folder.uri.fsPath, ...patch.file.split('/')));
        const doc = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(doc, { preview: false });
        const line = doc.lineAt(patch.line - 1);
        editor.selection = new vscode.Selection(line.range.start, line.range.end);
        editor.revealRange(line.range, vscode.TextEditorRevealType.InCenter);
        if (!(0, report_1.patchStillApplies)(line.text, patch.before)) {
            void vscode.window.showWarningMessage(`${patch.file}:${patch.line} changed since the heal was proposed; nothing was written.`);
            return 'changed';
        }
        const yes = await approve(`Apply the heal for ${chosen.locatorKey} to ${patch.file}:${patch.line}?`, `${chosen.diff ?? ''}\n\nCheck the element is the same one and the page did not change on purpose. The change is made in the editor, not saved: you can undo it.`);
        if (!yes)
            return 'declined';
        // Checked again after the question: the file may have changed while it was open.
        if (!(0, report_1.patchStillApplies)(doc.lineAt(patch.line - 1).text, patch.before))
            return 'changed';
        const edit = new vscode.WorkspaceEdit();
        edit.replace(uri, doc.lineAt(patch.line - 1).range, patch.after);
        await vscode.workspace.applyEdit(edit);
        return 'applied';
    };
    context.subscriptions.push(vscode.commands.registerCommand('aiqa.runTestAtCursor', runTestAtCursor), vscode.commands.registerCommand('aiqa.triageLastFailure', triageLastFailure), vscode.commands.registerCommand('aiqa.proposeHeal', proposeHeal));
    return {
        setApprover: (a) => {
            approve = a;
        },
        setPicker: (p) => {
            pick = p;
        },
    };
}
//# sourceMappingURL=extension.js.map