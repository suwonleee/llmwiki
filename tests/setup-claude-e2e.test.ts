import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { readServiceDefinition, serviceEnvEntry, supervisorStubs } from "./support/service-definition.ts";
import { engineCliCommand } from "../src/engine/paths.ts";

const ROOT = join(import.meta.dir, "..");

describe("fresh Claude Code setup", () => {
  let dir: string;
  let home: string;
  let profile: string;
  let bin: string;
  let path: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "llmwiki-setup-&-claude-"));
    home = join(dir, "home");
    profile = join(dir, "claude profile & work");
    bin = join(dir, "bin");
    mkdirSync(home, { recursive: true });
    mkdirSync(profile, { recursive: true });
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(profile, "settings.json"),
      JSON.stringify({
        permissions: { allow: ["Read"] },
        hooks: {
          SessionStart: [{ matcher: "", hooks: [{ type: "command", command: "keep-session-hook" }] }],
          Stop: [{ matcher: "", hooks: [{ type: "command", command: "keep-stop-hook" }] }],
        },
      }),
    );
    // The supervisor stub is whichever one THIS platform's install branch uses, so the run succeeds
    // deterministically here and never falls through to the cron path — which would write into the
    // developer's real crontab.
    for (const [name, body] of [["claude", "#!/bin/sh\nexit 0\n"], ...Object.entries(supervisorStubs())] as const) {
      const file = join(bin, name);
      writeFileSync(file, body);
      chmodSync(file, 0o755);
    }
    path = [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(":");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("merges both hooks, installs all commands, and remains idempotent", () => {
    const env = {
      ...process.env,
      HOME: home,
      CLAUDE_CONFIG_DIR: profile,
      LLMWIKI_STATE_DIR: join(dir, "state"),
      PATH: path,
      USER: "fresh-claude-user",
      SHELL: "/bin/zsh",
    };
    const runSetup = () =>
      Bun.spawnSync(["bash", join(ROOT, "setup.sh"), "--harness", "claude"], {
        cwd: ROOT,
        env,
        stdout: "pipe",
        stderr: "pipe",
      });

    const result = runSetup();
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);

    expect(result.exitCode).toBe(0);
    expect(output).toContain("setup installed");
    expect(output).toContain("Claude Code close-out: /wiki-save");
    // The launcher's folder is not on this PATH, so the command the person runs next is spelled in full.
    expect(output).toContain("1. Initialize a project: ~/.local/bin/llmwiki init <repo>");
    expect(output).toContain(`echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`);
    expect(output).toContain("Verify the installation anytime: ~/.local/bin/llmwiki doctor --harness claude");
    expect(output).not.toContain("changed after the last successful install"); // this is the first one
    expect(output).not.toContain("+ on PATH");
    expect(existsSync(join(home, ".local", "bin", "llmwiki"))).toBe(true);
    expect(output).toContain("read-injection hook present");
    expect(output).toContain("turn-context hook present");
    expect(output).toContain("commands present");

    // The daemon must carry the profile it was installed for, in whatever syntax this platform's
    // supervisor uses.
    expect(readServiceDefinition(home)).toContain(serviceEnvEntry("CLAUDE_CONFIG_DIR", profile));

    const settingsPath = join(profile, "settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    expect(settings.permissions).toEqual({ allow: ["Read"] });
    expect(settings.hooks.Stop[0].hooks[0].command).toBe("keep-stop-hook");
    expect(settings.hooks.SessionStart.flatMap((group: any) => group.hooks.map((hook: any) => hook.command))).toEqual(
      expect.arrayContaining(["keep-session-hook", `bash '${ROOT}/hooks/sessionstart-inject.sh'`]),
    );
    expect(
      settings.hooks.UserPromptSubmit.flatMap((group: any) => group.hooks.map((hook: any) => hook.command)),
    ).toContain(`bash '${ROOT}/hooks/userpromptsubmit-inject.sh'`); // shell-quoted: a clone path may contain spaces

    const installed: Record<string, string> = {};
    for (const name of ["wiki-save", "wiki-ask", "wiki-deep", "wiki-quiz", "wiki-doctor"]) {
      const command = join(profile, "commands", `${name}.md`);
      installed[name] = readFileSync(command, "utf8");
      expect(installed[name]).toContain(`# /${name}`);
      if (name !== "wiki-doctor") expect(installed[name]).toContain(ROOT);
      expect(installed[name]).not.toContain("~/llmwiki");
    }
    expect(installed["wiki-save"]).toContain("`## 1. <label>`"); // the installed skill carries the structure contract
    expect(installed["wiki-save"]).toContain("supporting detail at `    -`");
    expect(installed["wiki-save"]).toContain("noun phrases or telegraphic endings");
    // Quoted: this line is the definition an agent reads for how to run the engine, and a clone
    // path with a space in it splits the bare form in half (paths.ts).
    expect(installed["wiki-doctor"]).toContain(
      `${engineCliCommand(ROOT)} doctor --harness claude --fix`,
    );
    expect(installed["wiki-doctor"]).toContain(`bun ${ROOT}/src/daemon/wire.ts`);
    expect(installed["wiki-doctor"].indexOf("doctor --harness claude --fix")).toBeLessThan(
      installed["wiki-doctor"].indexOf("llmwiki wiki-doctor <repo> --fix"),
    );

    const rerun = runSetup();
    expect(rerun.exitCode).toBe(0);
    const rerunSettings = JSON.parse(readFileSync(settingsPath, "utf8"));
    const sessionCommands = rerunSettings.hooks.SessionStart.flatMap((group: any) =>
      group.hooks.map((hook: any) => hook.command),
    );
    const turnCommands = rerunSettings.hooks.UserPromptSubmit.flatMap((group: any) =>
      group.hooks.map((hook: any) => hook.command),
    );
    expect(sessionCommands.filter((command: string) => command.includes("sessionstart-inject.sh"))).toHaveLength(1);
    expect(turnCommands.filter((command: string) => command.includes("userpromptsubmit-inject.sh"))).toHaveLength(1);
    expect(sessionCommands).toContain("keep-session-hook");
    expect(rerunSettings.hooks.Stop[0].hooks[0].command).toBe("keep-stop-hook");
    for (const [name, content] of Object.entries(installed)) {
      expect(readFileSync(join(profile, "commands", `${name}.md`), "utf8")).toBe(content);
    }

    env.PATH = `${join(home, ".local", "bin")}:${path}`;
    const onPath = new TextDecoder().decode(runSetup().stdout);
    expect(onPath).toContain("1. Initialize a project: llmwiki init <repo>");
    expect(onPath).not.toContain("export PATH");
  });

  // The VS Code extension and the desktop app bring their own Claude Code and read the same settings
  // file. Setup refused both because `claude` was not on PATH.
  test("installs for a Claude Code that lives in an editor or the desktop app", () => {
    rmSync(join(bin, "claude"));
    const run = (...args: string[]) => {
      const r = Bun.spawnSync(["bash", join(ROOT, "setup.sh"), ...args], {
        cwd: ROOT, stdout: "pipe", stderr: "pipe",
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: profile, LLMWIKI_STATE_DIR: join(dir, "state"), PATH: path, USER: "editor-user", SHELL: "/bin/zsh" },
      });
      return { code: r.exitCode, output: new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr) };
    };
    const unused = run("--harness", "claude"); // never opened there either: nothing to install into
    expect(unused.code).toBe(1);
    expect(unused.output).toContain("open Claude Code there once");
    mkdirSync(join(profile, "projects"));
    for (const args of [["--harness", "claude"], []]) {
      const { code, output } = run(...args);
      expect(code).toBe(0);
      expect(output).toContain("setup installed");
    }
    expect(readFileSync(join(profile, "settings.json"), "utf8")).toContain("hooks/pretooluse-inject.sh");
  });
});
