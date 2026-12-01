#!/usr/bin/env node
// PreToolUse hook: refuses shell commands that destroy work, publish, skip checks or leak secrets.
// Exit 2 blocks the call; the message on stderr goes back to the assistant so it can choose another way.
// Pushing is the person's job in this project, so `git push` is refused too.
import { pathToFileURL } from 'node:url';
import { readEvent, toolInput, toolName } from './common.mjs';

/** [pattern, why] pairs. Each message names the rule and says what to do instead. */
export const RULES = [
  [
    /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)[a-zA-Z]*\s+(\/|~|\$HOME|\/\*|\.\s*$|\*)(\s|$)/,
    'rm -rf on /, ~, . or * deletes far more than a task needs. Remove the specific path.',
  ],
  [
    /\bRemove-Item\b[^|;]*-Recurse[^|;]*\b[A-Za-z]:\\?(\s|$|")/i,
    'Remove-Item -Recurse on a whole drive. Remove the specific folder.',
  ],
  [/\bgit\s+push\b/, 'git push: the person pushes in this project. Stop and tell them the branch is ready.'],
  [/\bgit\s+reset\s+--hard\b/, 'git reset --hard throws away uncommitted work. Use git stash, or ask first.'],
  [
    /\bgit\s+clean\s+-[a-zA-Z]*[fdx][a-zA-Z]*[fdx]/,
    'git clean -fd/-fdx deletes untracked files for good. List them with git clean -n and ask.',
  ],
  [
    /\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/,
    'Discarding every local change. Name the files, or ask first.',
  ],
  [
    /\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(sh|bash|zsh|iex|Invoke-Expression|pwsh|powershell|python)\b/i,
    'Piping a download into a shell runs code nobody has read. Download, read, then run.',
  ],
  [
    /\b(mkfs(\.\w+)?|diskpart|format\s+[A-Za-z]:|fdisk|dd\s+if=)/i,
    'Disk formatting or raw writes. Never from an assistant.',
  ],
  [/\bdel\s+\/s\b/i, 'del /s deletes a whole tree. Remove the specific files.'],
  [/\b(shutdown|reboot|Restart-Computer|Stop-Computer)\b/i, 'Shutting down or restarting the machine.'],
  [/\b(npm|pnpm|yarn)\s+publish\b/, 'Publishing a package is a release step for a person.'],
  [/--no-verify\b/, '--no-verify skips the commit hooks that keep the repo green. Fix what they report.'],
  [
    /(>|>>|\bTee-Object\b|\bSet-Content\b|\bOut-File\b|\bcp\b|\bmv\b|\bcopy\b)[^|;&]*\.env(?!\.example)(\.[\w.-]+)?(\s|$|")/i,
    'Writing to a .env file. Secrets stay with the person; edit .env.example instead.',
  ],
  [/\bk8s:down\b/, 'k8s:down removes the local cluster. Ask the person first.'],
];

/** Returns the reason a command must not run, or null when it may. */
export function classifyCommand(command) {
  const c = String(command ?? '');
  for (const [pattern, why] of RULES) if (pattern.test(c)) return why;
  return null;
}

function main() {
  const event = readEvent();
  const name = toolName(event);
  if (name && !/^(Bash|run_in_terminal|runInTerminal|terminal|shell|execute)$/i.test(name)) return;
  const input = toolInput(event);
  const command = typeof input === 'string' ? input : (input.command ?? input.cmd ?? '');
  const why = classifyCommand(command);
  if (!why) return;
  process.stderr.write(
    `Blocked by ai-kit guard-command: ${why}\nCommand: ${String(command).slice(0, 300)}\n`,
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
