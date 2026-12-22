// What a person meets on a machine that is not the author's.
//
// Every case here was hit by following the README on clean machines, a Linux container per agent
// (2026-12-22). The editor-only install is in setup-claude-e2e.test.ts.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { onPath, pathCommand, spell } from "../src/engine/path-hint.ts";
import { hasInstallReceipt } from "../src/engine/update-check.ts";
import { git, makeGitRepo, tempDir } from "./support/git-repo.ts";
import { supervisorStubs } from "./support/service-definition.ts";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const dirs: string[] = [];
const temp = (name: string) => { const d = tempDir(`llmwiki-first-run-${name}-`); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
/** A home of its own, and a service manager that is not the developer's. */
function isolated(home: string) {
  const bin = join(home, "bin");
  mkdirSync(bin);
  for (const [name, body] of Object.entries(supervisorStubs())) writeFileSync(join(bin, name), body, { mode: 0o755 });
  return { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, LLMWIKI_STATE_DIR: join(home, "state"), LLMWIKI_LANG: "en" };
}

// The README's next command after setup failed with "command not found": the line setup printed was
// buried in the middle of its output and lasted only until that terminal closed.
describe("putting `llmwiki` on PATH", () => {
  const home = "/Users/me";
  const bin = `${home}/.local/bin`;
  test("is spelled for the login shell and lasts", () => {
    for (const [SHELL, platform, command] of [
      ["/bin/zsh", "darwin", `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`],
      ["/bin/bash", "darwin", `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bash_profile`],
      ["/usr/bin/bash", "linux", `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc`],
      ["/opt/homebrew/bin/fish", "darwin", "fish_add_path ~/.local/bin"],
    ] as const) expect(pathCommand(bin, home, { SHELL }, platform)).toEqual({ how: "run", command });
    expect(pathCommand(bin, home, { SHELL: "/bin/zsh", ZDOTDIR: `${home}/.config/zsh` }, "linux").command).toEndWith(">> ~/.config/zsh/.zshrc");
  });
  test("an unknown shell or an unusual folder gets the line to add, not a command that may misquote it", () => {
    expect(pathCommand(bin, home, {}, "linux")).toEqual({ how: "add", command: `export PATH="$HOME/.local/bin:$PATH"` });
    expect(pathCommand("/tmp/it's here", home, { SHELL: "/bin/zsh" }, "darwin")).toEqual({ how: "add", command: `export PATH='/tmp/it'"'"'s here':"$PATH"` });
  });
  test("nothing prints a line that ends with the terminal any more", () => {
    for (const file of ["src/daemon/wire-codex.ts", "src/daemon/wire-opencode.ts", "src/daemon/wire-launcher.ts", "src/engine/doctor.ts"])
      expect(readFileSync(join(ROOT, file), "utf8"), file).not.toContain("export PATH=");
  });
  test("until then the full spelling works in every shell", () => {
    expect(spell(`${bin}/llmwiki`, home)).toBe("~/.local/bin/llmwiki");
    expect(spell("/opt/x/llmwiki", home)).toBe("/opt/x/llmwiki");
    expect(spell("/Users/me/my bin/llmwiki", home)).toBe("'/Users/me/my bin/llmwiki'");
    expect(onPath(bin, { PATH: `/usr/bin:${bin}` })).toBe(true);
    expect(onPath(bin, { PATH: "/usr/bin" })).toBe(false);
  });
});

test("doctor does not claim that files changed since an install that never happened", () => {
  const home = temp("doctor-home");
  const env = isolated(home);
  const doctor = (extra: Record<string, string> = {}) => spawnSync(process.execPath, [CLI, "doctor", "--harness", "claude"], { encoding: "utf8", env: { ...env, ...extra } }).stdout;
  expect(hasInstallReceipt(join(home, "state"))).toBe(false);
  expect(doctor()).toContain("[update] • not installed by setup yet");
  expect(doctor()).not.toContain("changed after the last successful install");
  expect(doctor({ LLMWIKI_SETUP_CHECK: "1" })).not.toContain("[update]"); // setup records the install next
});

test("doctor names the engine files only when one is missing", () => {
  const home = temp("core");
  const env = isolated(home);
  const core = (root: string) => spawnSync(process.execPath, [join(root, "src/cli.ts"), "doctor", "--harness", "claude"], { encoding: "utf8", env }).stdout.split("\n").filter((l) => l.includes("[core]"));
  expect(core(ROOT)).toEqual([expect.stringMatching(/^  \[core\] ✅ all \d+ engine files present$/)]);
  const clone = join(home, "clone");
  for (const d of ["src", "adapters", "hooks", "skill", "daemon", "setup.sh", "package.json"]) cpSync(join(ROOT, d), join(clone, d), { recursive: true });
  rmSync(join(clone, "skill/wiki-ask.md"));
  expect(core(clone)).toEqual(["  [core] ❌ skill/wiki-ask.md"]);
});

// The wiki is for whoever opens the repository next, with any tool, and that takes a commit.
describe("init says what to commit", () => {
  const init = (repo: string, lang: string) => {
    const r = spawnSync(process.execPath, [CLI, "init", repo], { encoding: "utf8", env: { ...process.env, LLMWIKI_LANG: lang } });
    expect(r.status).toBe(0);
    return r.stdout;
  };
  test("while the new wiki is not committed, in the wiki's language", () => {
    for (const [lang, line] of [["en", "Next: commit docs/wiki"], ["ko", "다음: docs/wiki"]] as const) {
      const repo = makeGitRepo(join(temp(`init-${lang}`), "p"));
      expect(init(repo, lang)).toContain(line);
      git(repo, ["add", "-A"]);
      git(repo, ["commit", "-q", "-m", "wiki"]);
      expect(init(repo, lang)).not.toContain(line);
    }
  });
  test("but not where git ignores the wiki", () => {
    const repo = makeGitRepo(join(temp("init-ignored"), "p"));
    writeFileSync(join(repo, ".gitignore"), "docs/wiki/\n");
    expect(init(repo, "en")).not.toContain("Next: commit");
  });
});

// launchd knows one job by the daemon's name, whichever copy registered it last. Doctor looked only
// at the name and called a daemon healthy that belonged to another folder (seen on a real machine).
test.skipIf(process.platform !== "darwin")("doctor says whose daemon runs under the shared name", () => {
  const home = temp("daemon");
  const env = isolated(home);
  mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  writeFileSync(join(home, "Library/LaunchAgents/com.llmwiki.daemon.plist"), "<plist/>\n");
  const daemon = (root: string) => {
    writeFileSync(join(home, "bin/launchctl"), `#!/bin/sh\ncase "$1" in list) printf '7\\t0\\tcom.llmwiki.daemon\\n';; print) printf '\\targuments = {\\n\\t\\t/x/bun\\n\\t\\t%s\\n\\t}\\n' '${root}/src/daemon/watch.ts';; esac\n`, { mode: 0o755 });
    return spawnSync(process.execPath, [CLI, "doctor", "--harness", "claude"], { encoding: "utf8", env }).stdout;
  };
  expect(daemon(ROOT)).toContain("[daemon] ✅ loaded (launchctl)");
  const other = daemon("/Users/me/old clone");
  expect(other).toContain("[daemon] ⚠️ another copy runs under this name: /Users/me/old clone/src/daemon/watch.ts");
  expect(other).not.toContain("✅ loaded");
});
