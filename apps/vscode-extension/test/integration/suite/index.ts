import assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { AiqaApi } from '../../../src/extension';
import type { HealProposal } from '../../../src/report';

/** Runs inside VS Code's extension host. No test framework: a list of checks, run in order. */
const checks: [string, () => Promise<void>][] = [];
const check = (name: string, fn: () => Promise<void>) => checks.push([name, fn]);

const root = () => vscode.workspace.workspaceFolders![0]!.uri;
const open = async (rel: string) => vscode.window.showTextDocument(vscode.Uri.joinPath(root(), rel));

async function api(): Promise<AiqaApi> {
  const ext = vscode.extensions.getExtension<AiqaApi>('logeshlodi.aiqa-vscode');
  assert.ok(ext, 'the extension is installed');
  return ext.activate();
}

check('its three commands are registered', async () => {
  await api();
  const commands = await vscode.commands.getCommands(true);
  for (const c of ['aiqa.runTestAtCursor', 'aiqa.triageLastFailure', 'aiqa.proposeHeal'])
    assert.ok(commands.includes(c), c);
});

check('runs the test under the cursor by its file and line', async () => {
  const editor = await open('tests/example.spec.ts');
  // Inside the second test (line 9), on its second line.
  editor.selection = new vscode.Selection(10, 4, 10, 4);
  const run = (await vscode.commands.executeCommand('aiqa.runTestAtCursor', { dryRun: true })) as {
    cwd: string;
    commandLine: string;
  };
  assert.equal(run.commandLine, 'npx playwright test tests/example.spec.ts:9');
  assert.equal(vscode.Uri.file(run.cwd).fsPath, root().fsPath);
  // Above every test: the whole file.
  editor.selection = new vscode.Selection(0, 0, 0, 0);
  const whole = (await vscode.commands.executeCommand('aiqa.runTestAtCursor', { dryRun: true })) as {
    commandLine: string;
  };
  assert.equal(whole.commandLine, 'npx playwright test tests/example.spec.ts');
});

check('triages the newest failed run through the MCP server and shows it', async () => {
  const markdown = (await vscode.commands.executeCommand('aiqa.triageLastFailure')) as string;
  assert.match(markdown, /run ` ui-01 `/); // the newest run with a failure, not the newest run
  assert.match(markdown, /Verdict: \*\*product\*\*, high confidence, by rules/);
  // A backtick in a test title cannot close the code span it is shown in.
  assert.match(markdown, /`` checkout › pays with a `card` ``/);
  assert.equal(vscode.window.activeTextEditor?.document.languageId, 'markdown');
});

const ready = (items: HealProposal[]) => Promise.resolve(items.find((p) => p.status === 'ready'));
const lineThree = async () =>
  (await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root(), 'src/pages/login.page.ts'))).lineAt(2)
    .text;

check('a declined heal changes nothing', async () => {
  const a = await api();
  a.setPicker(ready);
  let asked = '';
  a.setApprover(async (question) => {
    asked = question;
    return false;
  });
  assert.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'declined');
  assert.equal(asked, 'Apply the heal for LoginPage.submit to src/pages/login.page.ts:3?');
  assert.equal(await lineThree(), "  readonly submit = this.page.locator('#login-button');");
});

check('an approved heal changes that one line, in the editor', async () => {
  const a = await api();
  a.setPicker(ready);
  a.setApprover(async () => true);
  assert.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'applied');
  assert.equal(await lineThree(), "  readonly submit = this.page.getByRole('button', { name: 'Login' });");
  // Not saved: the person saves, or undoes it.
  assert.equal(vscode.window.activeTextEditor?.document.isDirty, true);
});

check('a heal whose line changed since is refused, approved or not', async () => {
  const a = await api();
  let asked = false;
  a.setPicker(ready);
  a.setApprover(async () => (asked = true));
  assert.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'changed');
  assert.equal(asked, false);
});

check('a heal with no patch is shown with its reason and never asked about', async () => {
  const a = await api();
  a.setPicker((items) => Promise.resolve(items.find((p) => p.status === 'refused')));
  a.setApprover(async () => assert.fail('no question for a refused heal'));
  assert.equal(await vscode.commands.executeCommand('aiqa.proposeHeal'), 'refused');
});

export async function run(): Promise<void> {
  const failures: string[] = [];
  for (const [name, fn] of checks) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`  ✗ ${name}\n    ${String((error as Error).stack ?? error)}`);
    }
  }
  console.log(`${checks.length - failures.length} passed, ${failures.length} failed`);
  if (failures.length)
    throw new Error(`${failures.length} integration check(s) failed: ${failures.join('; ')}`);
}
