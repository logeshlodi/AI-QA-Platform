# Computer and terminal basics

Chapter-template: v1

## About this chapter

- **Read time:** 25 minutes
- **Difficulty:** Beginner
- **Prerequisites:** a computer with Windows, macOS or Linux
- **Learning objectives:** by the end you can
  - explain files, folders and paths, and read a path in this [repository](../glossary.md#repository);
  - open a [terminal](../glossary.md#terminal) and move around, list, create and read files;
  - run a command from this repository's [README](../glossary.md#readme) and read what it prints.

## Concept: files, folders and paths

### What it is

A **file** holds data: a document, a picture, a program. A **folder** (also called a directory)
holds files and other folders. A **path** is the address of a file: the folders you go through to
reach it, separated by `/` (macOS, Linux, the web) or `\` (Windows).

### Why we need it

Every tool you will use names files by their path: the [test runner](../glossary.md#runner), the editor, the error messages.
"Cannot find `tests/login.spec.ts`" only makes sense if you can read a path.

### Simple explanation

`packages/playwright-framework/tests/smoke/saucedemo.smoke.spec.ts` means: in the `packages` folder,
then `playwright-framework`, then `tests`, then `smoke`, the file `saucedemo.smoke.spec.ts`. The part
after the last dot (`.ts`) is the **extension**: it says what kind of file it is ([TypeScript](../glossary.md#typescript)).

An **absolute** path starts at the top of the disk (`C:\Users\you\…` or `/home/you/…`). A **relative**
path starts where you are now: `tests/smoke` means "the `tests` folder here, then `smoke`". `..` means
"the folder above".

### Analogy

A postal address read from big to small: country, city, street, house. A relative path is directions
from where you stand: "two doors down, then upstairs".

### Diagram

```mermaid
flowchart TB
  R["AI-QA-Platform (the repository)"] --> P[packages]
  R --> D[docs]
  P --> F[playwright-framework]
  F --> T[tests]
  T --> S[smoke]
  S --> X["saucedemo.smoke.spec.ts"]
```

### Real-world example

When you download a file, the browser saves it to a path such as `C:\Users\you\Downloads\report.pdf`.
"Show in folder" opens the folder part of that path.

### Enterprise and production example

On servers and in [CI](../glossary.md#ci), nobody clicks through folders: scripts name paths. A CI job that fails with
"no such file or directory" usually has a relative path that assumed a different starting folder.

### In this repository

The [folder and file guide](../repo-guide/README.md) explains every folder. The top level holds
`apps` (the demo apps), `packages` (the [test frameworks](../glossary.md#test-framework) and tools), `docs`, `infrastructure` (Docker,
Kubernetes, Jenkins, Azure) and `scripts`. Links in these chapters are relative paths: `../../` goes
up two folders.

### When to use it and when not to

- Use relative paths inside a project, so it works wherever it is cloned.
- Use absolute paths only for things outside the project (a downloaded file).

### Advantages and disadvantages

| Advantages                           | Disadvantages                                                         |
| ------------------------------------ | --------------------------------------------------------------------- |
| Relative paths work on every machine | They break if you run the command from another folder                 |
| Absolute paths are unambiguous       | They differ per machine and per [operating system](../glossary.md#os) |

### Common mistakes

1. Spaces in paths. `Playwright Workplace` must be quoted in a terminal: `cd "Playwright Workplace"`.
2. Mixing `\` and `/`. [Node.js](../glossary.md#nodejs) accepts `/` on Windows too; write `/` in code.
3. Case: `Tests` and `tests` are different folders on Linux (and so in CI), even if Windows ignores it.

### Best practices

- Keep folder names lower case, without spaces.
- When a tool says it cannot find a file, print the folder you are in first (`pwd`).

### Production recommendations

Build paths in code with `path.join`, never by gluing strings, so they work on every operating system.
This repository's scripts do that.

### Told three ways

- **To a junior engineer:** a path is an address, read from big to small; `..` is "up one".
- **To a senior engineer:** keep paths relative to the repository root and built with `path.join`;
  case-sensitive file systems catch what Windows hides.
- **In an interview:** "A path is a file's address; relative paths keep a project portable. I build
  them with path.join and keep names lower case, because CI runs on Linux where case matters."

### Questions

- **Interview:** Absolute versus relative path?
  <details><summary>Answer</summary>Absolute starts at the top of the disk; relative starts in the
  current folder.</details>
- **Coding:** What does `../../packages` mean from `docs/learning`?
  <details><summary>Answer</summary>Up to `docs`, up to the repository, then into `packages`.</details>
- **Scenario:** A test passes on Windows and fails in CI with "file not found". First guess?
  <details><summary>Answer</summary>A difference in letter case in the file name.</details>

## Concept: the terminal

### What it is

A **terminal** (also called a command line or shell) is a window where you type commands instead of
clicking. Windows has PowerShell; macOS and Linux have a shell called bash or zsh.

### Why we need it

Test tools, [Git](../glossary.md#git), Docker and CI are all driven by commands. A command is also easy to copy into a
guide or a [bug report](../glossary.md#bug-report), where a series of clicks is not.

### Simple explanation

You type a command, press Enter, and it prints an answer. The commands you need first:

| Do this                | macOS / Linux   | Windows PowerShell |
| ---------------------- | --------------- | ------------------ |
| Where am I?            | `pwd`           | `pwd`              |
| What is here?          | `ls`            | `ls`               |
| Go into a folder       | `cd tests`      | `cd tests`         |
| Go up one folder       | `cd ..`         | `cd ..`            |
| Make a folder          | `mkdir notes`   | `mkdir notes`      |
| Show a file            | `cat README.md` | `cat README.md`    |
| Stop a running command | Ctrl+C          | Ctrl+C             |

### Analogy

Clicking is pointing at a menu in a restaurant; the terminal is telling the waiter exactly what you
want. Faster once you know the words, and nothing is lost in translation.

### Diagram

```mermaid
sequenceDiagram
  participant You
  participant Shell as Terminal (shell)
  participant Program as A program, e.g. pnpm
  You->>Shell: pnpm test:smoke ⏎
  Shell->>Program: start it, with the words after its name
  Program-->>Shell: prints progress and results
  Program-->>Shell: exit code: 0 = success, other = failure
  Shell-->>You: shows the output and a new prompt
```

### Real-world example

A tester copies `npx playwright show-trace trace.zip` from a colleague's message, pastes it, and the
failed test opens in the [Trace](../glossary.md#trace) Viewer: no instructions needed beyond the command.

### Enterprise and production example

CI systems are terminals without a person: each step in a pipeline is a command, and the **[exit code](../glossary.md#exit-code)**
(the number a program returns when it stops; 0 means success) decides whether the step passed. That
is why every test command must exit non-zero when a test fails.

### In this repository

The README's Quick start is a list of commands. `pnpm` is the package manager here: `pnpm install`
downloads what the project needs, and `pnpm test:smoke` runs the [smoke tests](../glossary.md#smoke-test) (the names after `pnpm`
are defined in `package.json` under `scripts`). On Windows, `scripts\install-windows.ps1` is a
PowerShell script for the first install.

### When to use it and when not to

- Use it to run tests, Git and project scripts, and anything you will repeat or share.
- Clicking is fine for exploring a file tree; you do not have to give up the mouse.

### Advantages and disadvantages

| Advantages                            | Disadvantages                                       |
| ------------------------------------- | --------------------------------------------------- |
| Repeatable, scriptable, easy to share | You must learn the command names                    |
| The same commands run in CI           | A wrong command can delete files: read before Enter |

### Common mistakes

1. Running a command from the wrong folder. Check with `pwd` first.
2. Ignoring the last lines of the output: the error is usually there.
3. Pasting a command meant for bash into PowerShell (or the reverse); some differ.

### Best practices

- Read the whole command before pressing Enter, especially anything with `rm` or `del`.
- Use Tab to complete folder and file names; it prevents typos.
- Use the up arrow to repeat the last command.

### Production recommendations

Put every command a teammate needs into a script (`package.json` `scripts`) with a clear name, so
nobody has to remember flags. CI then calls the same script.

### Told three ways

- **To a junior engineer:** type a command, press Enter, read the last lines; Ctrl+C stops it.
- **To a senior engineer:** commands are how CI drives every tool; exit codes are the contract, so a
  failing test must exit non-zero.
- **In an interview:** "I work from the terminal for tests, Git and Docker because the same commands
  run in CI. Here, named scripts in package.json, such as pnpm test:smoke, hide the flags."

### Questions

- **Interview:** What is an exit code, and why does CI care?
  <details><summary>Answer</summary>The number a program returns when it ends; 0 means success.
  CI marks a step failed when it is not 0.</details>
- **Coding:** Open `package.json`. What command does `test:smoke` really run?
  <details><summary>Answer</summary>[Playwright](../glossary.md#playwright) in the playwright-framework package, with `--grep @smoke`.</details>
- **Scenario:** A command seems to hang. What do you do?
  <details><summary>Answer</summary>Read what it last printed; press Ctrl+C to stop it.</details>

## Exercises

1. In a terminal, go to your home folder, make a folder `qa-notes`, go into it and show where you are.
2. Write the relative path from `docs/learning` to `packages/examples`.

## Hands-on lab

In the cloned repository: run `pwd`, then `ls`, then `cd packages`, `ls`, `cd ..`. Then run
`pnpm test:smoke`, and after it finishes print the exit code: `echo $?` (macOS/Linux) or
`echo $LASTEXITCODE` (PowerShell).

## Mini project

Write a "cheat card" of the ten commands you used this week, each with one line saying what it does.
Keep it beside your keyboard.

## Quiz

1. What does `cd ..` do? <details><summary>Answer</summary>Goes up one folder.</details>
2. What does exit code 0 mean? <details><summary>Answer</summary>Success.</details>
3. Why lower-case file names? <details><summary>Answer</summary>Linux (and CI) treats case as different.</details>

## Flashcards

| Front     | Back                              |
| --------- | --------------------------------- |
| Path      | The address of a file             |
| `..`      | The folder above                  |
| Terminal  | Type commands instead of clicking |
| Exit code | 0 success, anything else failure  |

## Summary

Paths are addresses; relative ones keep a project portable. The terminal runs the same commands you
and CI use; read the last lines of the output, and check where you are with `pwd`.

## Revision

In a week, without notes, open a terminal, go to the repository and run one test.

## See also

- [Git and GitHub basics](07-git-and-github.md), next.
- [Troubleshooting](../../troubleshooting.md); the README's Quick start.
