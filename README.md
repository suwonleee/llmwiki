<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
    <img src="assets/banner.png" alt="Quiz_wiki" width="100%">
  </picture>
</p>

# llmwiki · Quiz_wiki

A wiki in your repository that every coding agent reads and adds to.

**English** · [한국어](readmes/README.ko.md) · [日本語](readmes/README.ja.md) · [中文](readmes/README.zh.md)

llmwiki keeps your project's decisions in `docs/wiki/`, a folder inside your own git repository. Claude Code, Codex and OpenCode write to it and read from it, so the next session knows what was decided and why. One tool is enough. If you use several, they share the folder.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/flow-en-dark.svg">
    <img src="assets/flow-en.svg" alt="An agent adds a short memo to docs/wiki when it commits. Later, any agent finds that page by topic and says what was decided before." width="100%">
  </picture>
</p>

- **Saved as you commit:** when your agent commits, it can add a memo of 10 lines or fewer: a new rule, a choice with its reason, or a failure not to repeat.
- **Found by topic:** for each request the agent searches the page titles and reads the one to three that fit. If the request conflicts with a past decision, it tells you first.
- **Small cost:** a session starts with 3 to 7 KB of context, even on a wiki of 340 pages. See [what it costs](#what-it-costs).
- **Yours:** Markdown in git, in the Open Knowledge Format (OKF v0.2). Storage and search run on your machine with Bun and SQLite. A project stays off until you turn it on.
- **Quizzes:** `/wiki-quiz` asks you about your own decisions, so that you remember them too.

## Choose a setup

| | Full install | Plugin | No install |
|---|---|---|---|
| Works with | Claude Code, Codex, OpenCode | Claude Code, Codex | any agent that reads `AGENTS.md` |
| Reads the wiki, adds memos to commits | ✔ | ✔ | ✔ |
| `/wiki-save`, `/wiki-ask`, `/wiki-quiz` and more | ✔ | ✔ | — |
| `llmwiki` command, backlog of past sessions | ✔ | — | — |
| You need | Git, [Bun](https://bun.sh) **1.2.21 or newer** | Git, Bun **1.2.21 or newer** | nothing |

People on one project can choose differently. All three use the same `docs/wiki/`.

## Quick start

### 1. Install

**Full install:**

```bash
cd ~
git clone https://github.com/suwonleee/llmwiki.git
cd ~/llmwiki
./setup.sh
```

Setup connects every coding agent it finds and ends with a short list of what to do next. To leave it to your agent instead, start `claude`, `codex` or `opencode` in this folder and paste:

```text
Read setup_text.md and install llmwiki for this machine and the coding agent I am currently using. Follow the file exactly, run the health checks, and tell me about any manual step that remains.
```

- **Claude Code in VS Code or the desktop app only:** open it there once, then run `./setup.sh --harness claude`.
- **Codex:** review and trust the hooks in `/hooks` when setup asks for it. **OpenCode:** restart it once after setup.
- **Windows:** run setup in Git Bash. WSL2 works like Linux.
- For a pinned install, choose a tag from [Releases](https://github.com/suwonleee/llmwiki/releases) before setup.

**Plugin** (Claude Code 2.1.275 or newer; for Codex and older versions see the [guide](readmes/GUIDE.md#other-ways-to-install)):

```bash
claude plugin install llmwiki --marketplace suwonleee/llmwiki
```

**No install:** paste the block from the [agent guide](readmes/AGENT-GUIDE.md) into your project's `AGENTS.md`. Claude Code also needs one line in `CLAUDE.md`, which the guide shows. Skip the next step.

### 2. Turn it on for a project

- **Full install:** run the command below. If your agent ran the setup, you can stay in the same setup session and ask it to do this.
- **Plugin:** open the project in Claude Code and enter `/wiki-doctor turn llmwiki on for this project`.

```bash
~/.local/bin/llmwiki init /absolute/path/to/my-project
```

Setup prints the one line that lets you type just `llmwiki`. On native Windows, use `bun <clone>/src/cli.ts init <repo>` from PowerShell.

Then commit `docs/wiki/` with the `.gitignore`, `.gitattributes` and `.mailmap` it creates. That is how your other tools and teammates get the same wiki.

### 3. Work as usual

Start a new session in the project. Memos come with commits, and the agent looks pages up by itself. The commands are for when you want more:

| When | Claude Code / OpenCode | Codex |
|---|---|---|
| End of a session worth keeping in full | `/wiki-save` | `$wiki-save` |
| Now and then (backlog, deeper cleanup) | `/wiki-deep` | `$wiki-deep` |
| Ask the wiki a question | `/wiki-ask` | `$wiki-ask` |
| The wiki looks wrong | `/wiki-doctor` | `$wiki-doctor` |
| Quiz yourself | `/wiki-quiz` | `$wiki-quiz` |

Wiki knowledge is created, changed or deleted only in a commit or when you ask for a save. A commit your agent makes, whether you asked for it or not, may bring one memo of 10 lines or fewer, which you review in the diff; a save hint does not authorize a write. To stop memos, tell the agent to leave the wiki alone, or set `LLMWIKI_SAVE_NUDGE=off`.

```bash
llmwiki status /absolute/path/to/my-project
llmwiki --help
llmwiki --version
```

`llmwiki <command> --help` explains one command. [Read the workflow and controls](readmes/GUIDE.md#saving-and-retrieval).

## What it costs

Measured with Claude Code in small trials. Your numbers will differ.

| When | What it adds |
|---|---|
| A session starts | 2.8 KB of context on a wiki of 5 pages, 6.6 KB on one of 340 |
| First commit of a session | One reminder of about 700 bytes. Sessions that wrote a memo produced 800–900 more output tokens, sessions with nothing to record about 200 |
| The agent looks pages up | About 6% more input tokens over 20 real requests than without a wiki |
| In the background | No model calls, unless you set `LLMWIKI_LLM_CMD` |

How this was measured, and what it does not show: [guide](readmes/GUIDE.md#does-it-help).

## New in v0.16.0

- **Memos with commits.** v0.15.0 wrote to the wiki only when you asked for a save, which is easy to forget.
- **Pages by topic.** Pages used to be suggested on every prompt because they shared words with it, and most had nothing to do with the request. The agent now searches titles for the topic.
- **Fewer ways to get stuck.** Hooks work when an editor or desktop app starts the agent without Bun on `PATH`. Claude Code no longer needs a `claude` command for setup. The plugin no longer ties hooks to a folder that its next update removes.

If you use the plugin and have run `/wiki-doctor` before, run it once more after updating. [All changes](https://github.com/suwonleee/llmwiki/releases)

## Update or uninstall

Updates are manual. Re-run setup after pulling: the daemon and installed OpenCode plugin need refreshing. Restart OpenCode afterwards.

```bash
cd ~/llmwiki
git pull && ./setup.sh
```

```bash
claude plugin marketplace update llmwiki && claude plugin update llmwiki@llmwiki   # plugin
```

```bash
./setup.sh --uninstall
```

Uninstall before moving or deleting the clone. Wiki files stay in your repositories; add `--purge-data` only to remove local runtime state too.

## Portable wiki: OKF v0.2

Wikis use [Open Knowledge Format v0.2](https://github.com/GoogleCloudPlatform/open-knowledge-format/blob/main/SPEC.md): typed YAML frontmatter, sources, relative Markdown links, folder indexes and a dated log. Your knowledge stays readable outside llmwiki. Wikis from before v0.14.0 are converted only when you choose.

```bash
llmwiki okf /path/to/project            # preview changes
llmwiki okf /path/to/project --commit   # apply after reviewing
llmwiki okf --bundle /path/to/project/docs/wiki  # check a bundle
```

## Documentation

- [User guide](readmes/GUIDE.md) — other ways to install, configuration, team use, troubleshooting and measurement results.
- [Agent guide](readmes/AGENT-GUIDE.md) — use the wiki without installing the engine.
- [Installation details](reference/INSTALLATION_FLOW.md) · [setup_text.md](setup_text.md)
- [Contributing](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md) · [Support](SUPPORT.md)
- [Privacy](PRIVACY.md) · [License: Apache-2.0](LICENSE)

The engine stores and searches locally. Your coding agent still follows its own provider settings. The guide includes small controlled experiments and one developer’s daily-use measurements, with their limits. They are not a general accuracy guarantee.
