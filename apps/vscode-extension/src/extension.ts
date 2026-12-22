// The VS Code extension: run the test under the cursor, triage the last failure and propose a heal,
// through the MCP server.
import path from 'node:path';
import * as vscode from 'vscode';
import { withMcp, type McpOptions } from './mcp';
import {
  lastFailedRun,
  patchStillApplies,
  proposalLabel,
  triageMarkdown,
  type HealProposal,
  type RunSummary,
  type TriageResult,
} from './report';
import { testRunFor } from './spec';

/**
 * Asked before a heal is written into a file, as the web app's chat asks before a change: nothing
 * is changed without a person's yes. Tests replace it; it is never skipped.
 */
export type Approver = (question: string, detail: string) => Promise<boolean>;

const askInModal: Approver = async (question, detail) =>
  (await vscode.window.showWarningMessage(question, { modal: true, detail }, 'Apply')) === 'Apply';

/** What the extension hands to its integration tests. */
export interface AiqaApi {
  setApprover(approver: Approver): void;
  setPicker(pick: (items: HealProposal[]) => Promise<HealProposal | undefined>): void;
}

function workspaceFolder(uri?: vscode.Uri): vscode.WorkspaceFolder | undefined {
  return (uri && vscode.workspace.getWorkspaceFolder(uri)) ?? vscode.workspace.workspaceFolders?.[0];
}

function mcpOptions(folder: vscode.WorkspaceFolder): McpOptions {
  const config = vscode.workspace.getConfiguration('aiqa', folder.uri);
  return {
    command: config.get<string>('mcp.command', 'pnpm'),
    args: config.get<string[]>('mcp.args', ['-s', 'mcp']),
    cwd: folder.uri.fsPath,
  };
}

async function showMarkdown(markdown: string): Promise<void> {
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: markdown });
  await vscode.window.showTextDocument(doc, { preview: true });
}

export function activate(context: vscode.ExtensionContext): AiqaApi {
  let approve = askInModal;
  let pick = async (items: HealProposal[]) =>
    (
      await vscode.window.showQuickPick(
        items.map((p) => ({ ...proposalLabel(p), proposal: p })),
        { title: 'Heals the platform recorded', placeHolder: 'Pick a healed locator to see its patch' },
      )
    )?.proposal;
  const output = vscode.window.createOutputChannel('AI-QA-Platform');
  context.subscriptions.push(output);

  /** The command line run, or undefined; with { dryRun: true } nothing is started (tests). */
  const runTestAtCursor = (options?: { dryRun?: boolean }) => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return void vscode.window.showInformationMessage('Open a spec file first.');
    const folder = workspaceFolder(editor.document.uri);
    if (!folder) return void vscode.window.showInformationMessage('Open the spec in a workspace folder.');
    const command = vscode.workspace
      .getConfiguration('aiqa', folder.uri)
      .get<string>('test.command', 'npx playwright test');
    const run = testRunFor(
      editor.document.uri.fsPath,
      editor.document.getText(),
      editor.selection.active.line,
      folder.uri.fsPath,
      command,
    );
    if ('problem' in run) return void vscode.window.showWarningMessage(run.problem);
    if (!options?.dryRun) {
      const terminal = vscode.window.createTerminal({ name: 'AI-QA test', cwd: run.cwd });
      terminal.show();
      terminal.sendText(run.commandLine);
    }
    return run;
  };

  const triageLastFailure = async () => {
    const folder = workspaceFolder(vscode.window.activeTextEditor?.document.uri);
    if (!folder) return void vscode.window.showInformationMessage('Open the AI-QA-Platform folder first.');
    try {
      const markdown = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Triaging the last failed run…' },
        () =>
          withMcp(mcpOptions(folder), async (mcp) => {
            const { runs } = await mcp.callTool<{ runs: RunSummary[] }>('list_runs', { limit: 50 });
            const run = lastFailedRun(runs);
            if (!run) return undefined;
            const { model, results } = await mcp.callTool<{ model: string; results: TriageResult[] }>(
              'triage_failures',
              { runId: run.runId, limit: 10 },
            );
            return triageMarkdown(run, model, results);
          }),
      );
      if (!markdown) return void vscode.window.showInformationMessage('No recorded run has a failed test.');
      await showMarkdown(markdown);
      return markdown;
    } catch (error) {
      output.appendLine(String(error));
      void vscode.window.showErrorMessage(`Triage failed: ${(error as Error).message}`);
      return undefined;
    }
  };

  /** 'applied', 'declined', 'changed', 'refused' or 'none', for the tests; the person sees messages. */
  const proposeHeal = async (): Promise<string> => {
    const folder = workspaceFolder(vscode.window.activeTextEditor?.document.uri);
    if (!folder)
      return (void vscode.window.showInformationMessage('Open the AI-QA-Platform folder first.'), 'none');
    let proposals: HealProposal[];
    try {
      ({ proposals } = await withMcp(mcpOptions(folder), (mcp) =>
        mcp.callTool<{ proposals: HealProposal[] }>('propose_heal', { limit: 20 }),
      ));
    } catch (error) {
      output.appendLine(String(error));
      void vscode.window.showErrorMessage(`Could not read the heals: ${(error as Error).message}`);
      return 'none';
    }
    if (proposals.length === 0) {
      void vscode.window.showInformationMessage('No healed locator is recorded yet.');
      return 'none';
    }
    const chosen = await pick(proposals);
    if (!chosen) return 'none';
    if (chosen.status !== 'ready' || !chosen.patch) {
      void vscode.window.showInformationMessage(
        `No patch for ${chosen.locatorKey}: ${chosen.reason ?? 'refused'}`,
      );
      return 'refused';
    }
    const patch = chosen.patch;
    const uri = vscode.Uri.file(path.join(folder.uri.fsPath, ...patch.file.split('/')));
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    const line = doc.lineAt(patch.line - 1);
    editor.selection = new vscode.Selection(line.range.start, line.range.end);
    editor.revealRange(line.range, vscode.TextEditorRevealType.InCenter);
    if (!patchStillApplies(line.text, patch.before)) {
      void vscode.window.showWarningMessage(
        `${patch.file}:${patch.line} changed since the heal was proposed; nothing was written.`,
      );
      return 'changed';
    }
    const yes = await approve(
      `Apply the heal for ${chosen.locatorKey} to ${patch.file}:${patch.line}?`,
      `${chosen.diff ?? ''}\n\nCheck the element is the same one and the page did not change on purpose. The change is made in the editor, not saved: you can undo it.`,
    );
    if (!yes) return 'declined';
    // Checked again after the question: the file may have changed while it was open.
    if (!patchStillApplies(doc.lineAt(patch.line - 1).text, patch.before)) return 'changed';
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, doc.lineAt(patch.line - 1).range, patch.after);
    await vscode.workspace.applyEdit(edit);
    return 'applied';
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('aiqa.runTestAtCursor', runTestAtCursor),
    vscode.commands.registerCommand('aiqa.triageLastFailure', triageLastFailure),
    vscode.commands.registerCommand('aiqa.proposeHeal', proposeHeal),
  );

  return {
    setApprover: (a) => {
      approve = a;
    },
    setPicker: (p) => {
      pick = p;
    },
  };
}
