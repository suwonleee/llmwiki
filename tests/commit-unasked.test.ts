// The commit an agent makes on its own (engine/commit-memo.ts unaskedCommitNote, hook-cli.ts
// edit-context-hook).
//
// Counted 2026-12-22 on 14 days of one person's sessions: of 388 turns in which an agent committed,
// 54 (14%) were turns that asked for it. The note that rides such a turn missed the rest: 0 of 16
// trial commits made under a standing "commit when done" rule carried a memo. So a session that has
// not been told yet gets the note with the result of its first commit.
//
// It must never block the commit. A first version held it until the memo was written. 172 of 778
// real commit commands (22%) also write files, a held command loses that as well, and in 2 of 23
// trials the agent then committed the memo alone and reported the code as changed.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commitDirectory } from "../src/engine/bash-writes.ts";
import { _saveNudgeDir } from "../src/engine/save-nudge.ts";
import { _turnStatePath, buildTurnContext } from "../src/engine/turncontext.ts";
import { enrollRepo, git, makeGitRepo, tempDir } from "./support/git-repo.ts";

const HOOK = join(import.meta.dir, "..", "src", "hook-cli.ts");
const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const saved = { lang: process.env.LLMWIKI_LANG, nudge: process.env.LLMWIKI_SAVE_NUDGE, rules: process.env.LLMWIKI_EDIT_RULES };
const cleanup: string[] = [];
beforeEach(() => {
  process.env.LLMWIKI_LANG = "ko";
  delete process.env.LLMWIKI_SAVE_NUDGE;
  delete process.env.LLMWIKI_EDIT_RULES;
});
afterEach(() => {
  for (const [k, v] of [["LLMWIKI_LANG", saved.lang], ["LLMWIKI_SAVE_NUDGE", saved.nudge], ["LLMWIKI_EDIT_RULES", saved.rules]] as const)
    v === undefined ? delete process.env[k] : (process.env[k] = v);
  for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
});

let serial = 0;
function project(enrolled = true) {
  const root = makeGitRepo(tempDir("llmwiki-commit-unasked-"));
  mkdirSync(join(root, "docs/wiki/3_decision"), { recursive: true });
  writeFileSync(join(root, "docs/wiki/3_decision/old.md"), "# 예전 결정\n본문\n");
  if (enrolled) enrollRepo(root);
  const session = `${root}-${serial++}`;
  cleanup.push(root, _saveNudgeDir(root, session), _turnStatePath(root, session));
  return { root, session };
}
/** Run the installed entry point the way Claude Code does before a Bash call. */
function before(root: string, session: string, command: string): { deny: boolean; text: string } {
  const r = spawnSync(process.execPath, [HOOK, "edit-context-hook", root], {
    input: JSON.stringify({ session_id: session, cwd: root, tool_name: "Bash", tool_input: { command }, hook_event_name: "PreToolUse" }), encoding: "utf8",
  });
  expect(r.status).toBe(0);
  if (!r.stdout.trim()) return { deny: false, text: "" };
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  return { deny: o.permissionDecision !== undefined, text: o.permissionDecisionReason ?? o.additionalContext ?? "" };
}
const COMMIT = 'git add src && git commit -m "fix: 재시도 축소"';
const SILENT = { deny: false, text: "" };
const TAG = "[llmwiki 커밋 메모]";

describe("is this command a commit?", () => {
  for (const [command, expected] of [
    ['git commit -m "fix"', true],
    ["git add -A && git commit -q -F msg.txt", true],
    ["sed -i '' s/3/2/ a.js && git commit -am 'x'", true],
    ['git -C "/a b/c" -c user.name=x commit -m y', true],
    ["git --no-pager commit", true],
    ["git commit -m \"$(cat <<'EOF'\nfix: x\nEOF\n)\"", true],
    ["(git commit -m x)", true],
    // not a new commit, or not a command at all
    ["git commit --amend --no-edit", false],
    ["git commit --dry-run", false],
    ["git log --grep commit", false],
    ["git config --get commit.template", false],
    ["git commit-tree HEAD^{tree}", false],
    ["git show HEAD^{commit}", false],
    ['echo "run git commit later"', false],
    ["# git commit", false],
    ["grep -rn 'git commit' docs", false],
    ["cat > run.sh <<'EOF'\ngit commit -m x\nEOF", false],
    ["git status", false],
  ] as const) test(JSON.stringify(command), () => expect(commitDirectory(command) !== null).toBe(expected));
});

describe("where does it commit?", () => {
  for (const [command, dir] of [
    ["git commit -m x", ""],
    ["cd web && git commit -m x", "web"],
    ["cd /abs/repo && git add . && git commit -m x", "/abs/repo"],
    ["git -C ../other commit -m x", "../other"],
    ["cd a && git -C b commit -m x", "a/b"],
    ["bash -c 'cd inner && git commit -m x'", "inner"],
    ['cd "$REPO" && git commit -m x', null], // only the shell knows: it may be another project
  ] as const) test(JSON.stringify(command), () => expect(commitDirectory(command)).toBe(dir));
});

describe("the first commit of a session that was not told", () => {
  test("runs, and brings the whole note once", () => {
    const { root, session } = project();
    const first = before(root, session, COMMIT);
    expect(first.deny).toBe(false);
    for (const clause of [TAG, "방금 커밋한 작업에", "docs/wiki/3_decision 또는 docs/wiki/4_insight", "10줄 이내", "이어서 커밋하라", "남길 것이 없으면 쓰지 마라", "다음 커밋부터는 메모를 같은 커밋에"]) expect(first.text).toContain(clause);
    expect(first.text.split("\n").length).toBe(1);
    for (let i = 0; i < 3; i++) expect(before(root, session, COMMIT)).toEqual(SILENT);
    expect(buildTurnContext(root, "이제 커밋해줘", session)).toContain("앞 안내대로"); // a later request points back to it
    expect(before(root, `${session}-next`, COMMIT).text).toContain(TAG);
    cleanup.push(_saveNudgeDir(root, `${session}-next`));
  });

  test("speaks the wiki's language", () => {
    process.env.LLMWIKI_LANG = "en";
    const { root, session } = project();
    const { text } = before(root, session, COMMIT);
    for (const clause of ["[llmwiki commit memo] If the work just committed set a new rule", "in 10 lines or fewer and commit it next.", "or nothing is worth keeping, write nothing.", "put the memo in the same commit."]) expect(text).toContain(clause);
  });

  test("runs together with an edit in the same command", () => {
    const { root, session } = project();
    const both = before(root, session, "sed -i '' 's/3/2/' src/http.js && git add src && git commit -m x");
    expect(both.deny).toBe(false);
    expect(both.text).toContain(TAG);
  });

  test("brings nothing when that cannot be remembered, or every commit would bring it", () => {
    const { root, session } = project();
    const dir = _saveNudgeDir(root, session);
    mkdirSync(dir, { mode: 0o700, recursive: true });
    writeFileSync(join(dir, "lock"), ""); // another writer, or one that died
    expect(before(root, session, COMMIT)).toEqual(SILENT);
    rmSync(join(dir, "lock"));
    writeFileSync(join(dir, "state.json"), "broken", { mode: 0o600 });
    expect(before(root, session, COMMIT)).toEqual(SILENT);
    rmSync(dir, { recursive: true });
    mkdirSync(dir, { mode: 0o755 }); // open to others: not trusted
    chmodSync(dir, 0o755);
    expect(before(root, session, COMMIT)).toEqual(SILENT);
    expect(before(root, "", COMMIT)).toEqual(SILENT); // no session to remember it by
  });

  test("brings nothing when a request already carried the note", () => {
    const { root, session } = project();
    expect(buildTurnContext(root, "고치고 커밋해줘", session)).toContain(TAG);
    expect(before(root, session, COMMIT)).toEqual(SILENT);
  });

  test("brings nothing after the person ruled out wiki edits, however much later", () => {
    const { root, session } = project();
    buildTurnContext(root, "위키는 건드리지 말고 타임아웃을 늘려줘", session);
    buildTurnContext(root, "좋아, 다음 것도 진행해", session);
    for (let i = 0; i < 2; i++) expect(before(root, session, COMMIT)).toEqual(SILENT);
  });

  test("brings nothing when it carries a wiki page, and the next one is told", () => {
    const { root, session } = project();
    writeFileSync(join(root, "docs/wiki/3_decision/new.md"), "# 새 결정\n본문\n");
    expect(before(root, session, 'git add src docs/wiki/3_decision/new.md && git commit -m "x"')).toEqual(SILENT);
    git(root, ["add", "docs/wiki/3_decision/new.md"]);
    expect(before(root, session, 'git commit -m "x"')).toEqual(SILENT);
    git(root, ["commit", "-q", "-m", "x"]);
    expect(before(root, session, COMMIT).text).toContain(TAG);
  });

  // 160 of the 778 real commit commands came after a compaction. In trials whose summary left the note
  // out, 0 of 6 sessions wrote a memo for their next commit, and 6 of 6 did once it was told again.
  for (const [entry, args] of [["the hook", [HOOK, "context-hook"]], ["the CLI twin", [CLI, "context", "--hook-event", "SessionStart"]]] as const)
    test(`brings the note again after a compaction, and only then (${entry})`, () => {
      const { root, session } = project();
      const start = (source: string) => expect(spawnSync(process.execPath, [...args, root], { input: JSON.stringify({ session_id: session, cwd: root, source, hook_event_name: "SessionStart" }), encoding: "utf8" }).status).toBe(0);
      expect(before(root, session, COMMIT).text).toContain(TAG);
      start("resume"); // the conversation, note included, is still there
      expect(before(root, session, COMMIT)).toEqual(SILENT);
      start("compact");
      expect(buildTurnContext(root, "커밋해줘", session)).toContain("10줄 이내"); // the full note: nothing is left to point back to
      expect(before(root, session, COMMIT)).toEqual(SILENT);
      start("compact");
      expect(before(root, session, COMMIT).text).toContain(TAG);
      buildTurnContext(root, "위키는 건드리지 마", session);
      start("compact");
      expect(before(root, session, COMMIT)).toEqual(SILENT); // what the person ruled out stays ruled out
    });

  test("is left alone where no memo can go, in other projects and with the switch off", () => {
    const ignored = project();
    writeFileSync(join(ignored.root, ".gitignore"), "docs/\n");
    expect(before(ignored.root, ignored.session, COMMIT)).toEqual(SILENT);
    const stranger = project(false);
    expect(before(stranger.root, stranger.session, COMMIT)).toEqual(SILENT);
    const { root, session } = project();
    process.env.LLMWIKI_SAVE_NUDGE = "off";
    expect(before(root, session, COMMIT)).toEqual(SILENT);
    delete process.env.LLMWIKI_SAVE_NUDGE;
    process.env.LLMWIKI_EDIT_RULES = "off"; // a different feature's switch
    expect(before(root, session, COMMIT).text).toContain(TAG);
  });

  test("is judged by the project it lands in, not the one the session is in", () => {
    const here = project();
    const enrolled = project();
    const stranger = project(false);
    expect(before(here.root, here.session, `cd ${stranger.root} && git commit -m x`)).toEqual(SILENT);
    expect(before(stranger.root, here.session, `git -C ${enrolled.root} commit -m x`).text).toContain(TAG);
    cleanup.push(_saveNudgeDir(enrolled.root, here.session));
  });

  test("waits for the retry when a path rule stops the same command", () => {
    const { root, session } = project();
    writeFileSync(join(root, "docs/wiki/3_decision/ua.md"), '---\ntitle: ua\nstatus: ready\nx-llmwiki: { applies_to: ["src/**"], rule: "외부 요청에 User-Agent" }\n---\n본문\n');
    const command = "sed -i '' 's/3/2/' src/http.js && git commit -am x";
    const stopped = before(root, session, command);
    expect(stopped.deny).toBe(true);
    expect(stopped.text).toContain("User-Agent");
    expect(stopped.text).not.toContain(TAG);
    const retried = before(root, session, command);
    expect(retried.deny).toBe(false);
    expect(retried.text).toContain(TAG);
  });
});

test("other commands bring nothing and record nothing", () => {
  const { root, session } = project();
  for (const c of ["git status", "git log --grep commit", "ls", "git commit --amend --no-edit"]) expect(before(root, session, c)).toEqual(SILENT);
  expect(existsSync(_saveNudgeDir(root, session))).toBe(false);
});
