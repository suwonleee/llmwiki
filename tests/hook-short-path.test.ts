// The hooks and the OpenCode plugin when the agent was not started from a shell.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enrollRepo, makeGitRepo, tempDir } from "./support/git-repo.ts";

const ROOT = join(import.meta.dir, "..");
const CLI = join(ROOT, "src", "cli.ts");
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const dirs: string[] = [];
const temp = (name: string) => { const d = tempDir(`llmwiki-short-path-${name}-`); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

// Claude Code runs a hook with its own environment. The Bun installer extends PATH in the shell's
// startup file, so an app that was not started from a shell can lack it. All three hooks then printed
// nothing and no error said why: 2051, 741 and 780 bytes with the shell's PATH, 0, 0 and 0 without.
describe("hooks started with only the system folders on PATH", () => {
  const elsewhere = ["/opt/homebrew/bin/bun", "/usr/local/bin/bun"].some(existsSync);
  function run(home: string, script: string, extra: Record<string, unknown>, PATH = SYSTEM_PATH) {
    const repo = join(home, "p");
    if (!existsSync(repo)) {
      makeGitRepo(repo);
      mkdirSync(join(repo, "docs/wiki/3_decision"), { recursive: true });
      writeFileSync(join(repo, "docs/wiki/3_decision/a.md"), "# a\nb\n");
      enrollRepo(repo);
    }
    const r = spawnSync("/bin/bash", [join(ROOT, "hooks", script)], {
      input: JSON.stringify({ session_id: `${home}-${script}`, cwd: repo, ...extra }), encoding: "utf8",
      env: { HOME: home, PATH, LLMWIKI_STATE_DIR: process.env.LLMWIKI_STATE_DIR ?? join(home, "state"), LLMWIKI_LANG: "en", CLAUDE_PROJECT_DIR: repo },
    });
    expect(r.status).toBe(0);
    return r.stdout;
  }
  const hooks = [
    ["sessionstart-inject.sh", { source: "startup" }, "[llmwiki"],
    ["userpromptsubmit-inject.sh", { prompt: "fix it and commit" }, "[llmwiki commit memo]"],
    ["pretooluse-inject.sh", { tool_name: "Bash", tool_input: { command: "git commit -m x" } }, "[llmwiki commit memo]"],
  ] as const;
  for (const [script, payload, expected] of hooks) {
    test(`${script} finds Bun where its installer puts it`, () => {
      const home = temp("bun-home");
      mkdirSync(join(home, ".bun/bin"), { recursive: true });
      symlinkSync(process.execPath, join(home, ".bun/bin/bun"));
      expect(run(home, script, payload)).toContain(expected);
    });
    test(`${script} finds the Bun setup ran with, wherever that is`, () => {
      const home = temp("launcher");
      mkdirSync(join(home, ".local/bin"), { recursive: true });
      writeFileSync(join(home, ".local/bin/llmwiki"), `#!/bin/sh\n# llmwiki launcher (llmwiki-managed)\nexec '${process.execPath}' '${CLI}' "$@"\n`);
      expect(run(home, script, payload)).toContain(expected);
    });
  }
  test("the Bun on PATH still comes first", () => {
    const home = temp("path-first");
    mkdirSync(join(home, "bin"));
    writeFileSync(join(home, "bin/bun"), "#!/bin/sh\necho FROM-PATH\n", { mode: 0o755 });
    mkdirSync(join(home, ".bun/bin"), { recursive: true });
    symlinkSync(process.execPath, join(home, ".bun/bin/bun"));
    expect(run(home, "pretooluse-inject.sh", hooks[2][1], `${join(home, "bin")}:${SYSTEM_PATH}`)).toBe("FROM-PATH\n");
  });
  test.skipIf(elsewhere)("without any Bun they stay silent and let the agent work", () => {
    for (const [script, payload] of hooks) expect(run(temp("no-bun"), script, payload)).toBe("");
  });
});

test("the installed OpenCode plugin carries the Bun it was installed with", () => {
  const source = readFileSync(join(ROOT, "adapters/opencode/llmwiki.ts"), "utf8");
  expect(source).toMatch(/^const BUN = Bun\.which\("bun"\) \?\? .*$/m);
  expect(source.replace(/^const BUN = .*$/m, "")).not.toMatch(/`bun \$|\["bun",/); // no call relies on PATH alone
});
