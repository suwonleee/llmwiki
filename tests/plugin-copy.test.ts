// The engine inside a plugin's folder.
//
// A harness unpacks a plugin into a folder named after its version and removes it after an update.
// `/wiki-doctor`, the command the guide gave plugin users, ran `doctor --fix` there and wrote that
// folder into settings.json (found 2026-12-22 on an isolated plugin-only home). After the next update
// those hooks point at nothing, and the new version's own hooks stand aside for them.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { enrollRepo, makeGitRepo, tempDir } from "./support/git-repo.ts";
import { supervisorStubs } from "./support/service-definition.ts";

const ROOT = join(import.meta.dir, "..");
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function machine() {
  const home = tempDir("llmwiki-plugin-copy-");
  dirs.push(home);
  const profile = join(home, ".claude");
  const plugin = join(profile, "plugins/cache/llmwiki/llmwiki/0.16.0");
  mkdirSync(join(profile, "projects"), { recursive: true });
  for (const d of ["src", "adapters", "hooks", "skill", "daemon", "setup.sh", "package.json"]) cpSync(join(ROOT, d), join(plugin, d), { recursive: true });
  const settings = join(profile, "settings.json");
  // The installers must refuse. If they ever do not, they still must not reach the developer's own
  // service manager: without these stubs the first run of this file replaced a live capture daemon.
  const bin = join(home, "bin");
  mkdirSync(bin);
  for (const [name, body] of Object.entries({ ...supervisorStubs(), crontab: "#!/bin/sh\nexit 0\n" })) writeFileSync(join(bin, name), body, { mode: 0o755 });
  const env = { HOME: home, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, LLMWIKI_STATE_DIR: join(home, "state"), LLMWIKI_LANG: "en" };
  const run = (cmd: string[], extra: Record<string, string> = {}, input = "") => {
    const r = spawnSync(cmd[0]!, cmd.slice(1), { encoding: "utf8", env: { ...env, ...extra }, input });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return { home, profile, plugin, settings, run, doctor: (...a: string[]) => run([process.execPath, join(plugin, "src/cli.ts"), "doctor", "--harness", "claude", ...a]) };
}
const hook = (path: string) => ({ matcher: "", hooks: [{ type: "command", command: `bash '${path}'` }] });
const theirs = { matcher: "", hooks: [{ type: "command", command: "keep-this-hook" }] };

describe("doctor in a plugin's folder", () => {
  test("wires nothing and says why, with and without --fix", () => {
    const m = machine();
    writeFileSync(m.settings, "{}");
    for (const args of [[], ["--fix"]]) {
      const { code, out } = m.doctor(...args);
      expect(out).toContain("[plugin] ✅");
      expect(out).toContain("✅ healthy.");
      expect(code).toBe(0);
      expect(out).not.toContain("setup.sh");
      expect(readFileSync(m.settings, "utf8")).toBe("{}");
      expect(existsSync(join(m.profile, "commands"))).toBe(false);
    }
  });

  test("removes only what an earlier repair tied to a plugin's folder", () => {
    const m = machine();
    const old = join(m.profile, "plugins/cache/llmwiki/llmwiki/0.15.0/hooks");
    const clone = "/Users/me/llmwiki/hooks/pretooluse-inject.sh";
    writeFileSync(m.settings, JSON.stringify({ model: "x", hooks: {
      SessionStart: [theirs, hook(`${old}/sessionstart-inject.sh`)], UserPromptSubmit: [hook(`${old}/userpromptsubmit-inject.sh`)], PreToolUse: [hook(clone)],
    } }));
    mkdirSync(join(m.profile, "commands"));
    writeFileSync(join(m.profile, "commands/wiki-save.md"), `run bun "${dirname(old)}/src/cli.ts"\n\n<!-- installed by llmwiki (owned; removed by uninstall) -->\n`);
    writeFileSync(join(m.profile, "commands/wiki-ask.md"), "my own command\n");

    const report = m.doctor();
    expect(report.code).toBe(1);
    expect(report.out).toContain("doctor --harness claude --fix");
    const fixed = m.doctor("--fix");
    expect(fixed.code).toBe(0);
    expect(JSON.parse(readFileSync(m.settings, "utf8"))).toEqual({ model: "x", hooks: { SessionStart: [theirs], PreToolUse: [hook(clone)] } });
    expect(readdirSync(join(m.profile, "commands"))).toEqual(["wiki-ask.md"]);
    expect(readdirSync(m.profile).filter((f) => f.startsWith("settings.json.bak."))).toHaveLength(1);
    expect(m.doctor().out).toContain("✅ healthy.");
  });
});

test("nothing installs itself from a plugin's folder", () => {
  const m = machine();
  writeFileSync(m.settings, "{}");
  for (const cmd of [["bash", join(m.plugin, "setup.sh")], ["bash", join(m.plugin, "daemon/install.sh")], ...["wire", "wire-codex", "wire-opencode", "wire-launcher"].map((w) => [process.execPath, join(m.plugin, `src/daemon/${w}.ts`)])]) {
    const { code, out } = m.run(cmd);
    expect(out, cmd[1]).toContain("belongs to a plugin");
    expect(code, cmd[1]).toBe(1);
  }
  expect(readFileSync(m.settings, "utf8")).toBe("{}");
  for (const made of [".codex", ".config", ".local"]) expect(existsSync(join(m.home, made)), made).toBe(false);
});

describe("the plugin's own hooks", () => {
  function start(wired: string) {
    const m = machine();
    writeFileSync(m.settings, JSON.stringify({ hooks: { SessionStart: [hook(wired)] } }));
    const repo = join(m.home, "p");
    makeGitRepo(repo);
    mkdirSync(join(repo, "docs/wiki"), { recursive: true });
    writeFileSync(join(repo, "docs/wiki/current-state.md"), "---\ntitle: Now\n---\n\n- x\n");
    enrollRepo(repo);
    return m.run(["bash", join(m.plugin, "hooks/sessionstart-inject.sh")], { CLAUDE_PLUGIN_ROOT: m.plugin, CLAUDE_PROJECT_DIR: repo, LLMWIKI_STATE_DIR: process.env.LLMWIKI_STATE_DIR ?? join(m.home, "state") }, JSON.stringify({ session_id: "s", cwd: repo })).out;
  }
  test("stand aside for a clone install", () => expect(start("/Users/me/my llmwiki/hooks/sessionstart-inject.sh")).toBe(""));
  test("but not for hooks tied to an older copy of the plugin", () => expect(start("/Users/me/.claude/plugins/cache/llmwiki/llmwiki/0.15.0/hooks/sessionstart-inject.sh")).toContain("[llmwiki"));
});
