// Authoring timing is a cold-start contract: every session must be told to DEFER page-writing to
// the /wiki-save close-out. Mid-session authoring burns the working context on meta-work and
// produces records without the whole-session view; deferring costs nothing because capture
// preserves the transcript (observed 2026-07-27: one work session produced three mid-session
// docs(wiki) commits the close-out would have filed better, and the human chose the deferral).
// This file pins the clause in BOTH shipped rule languages so it cannot silently vanish from the
// injected rules. LLMWIKI_LANG is pinned per case — the suite must not depend on the developer's
// shell language (same lesson as init-scaffold).
//
// 2026-08-21: the rule was compressed (the cold-start block was 24.2% of a 7.7KB injection, and
// the long form duplicated the /wiki-save skill). What the cold start owes a session is now
// pinned as three CLAUSES, not one sentence — deferral, the prohibition, and the exception —
// plus the route to the detail. The detail itself is pinned where it moved to: the skill.
//
// 2026-12-22: the user widened the authorization. A commit request now also permits one short wiki
// memo in that same commit: save-only authorization left the wiki almost unwritten, and a memo is
// reviewed in the diff like code. The two authorization tests below therefore pin "a commit
// request OR a save" where they used to pin "an explicit save" alone. "A suggestion is not
// authorization" is unchanged. What the memo looks like is not here: trials showed a rule read at
// session start no longer acting at commit time, so it rides the commit turn (commit-memo.test.ts).
import { test, expect, afterEach } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildContext } from "../src/engine/context.ts";
import { ensureSkeleton } from "../src/engine/update.ts";
import { _resetForTests, renderRuleTitleScan } from "../src/engine/config.ts";
import { resetEnrollmentCache } from "../src/engine/enrollment.ts";
import { enrollRepo, makeGitRepo } from "./support/git-repo.ts";
import { buildTurnContext } from "../src/engine/turncontext.ts";
import { loadEditRules } from "../src/engine/edit-rules.ts";

const tmps: string[] = [];
const savedLang = process.env.LLMWIKI_LANG;

// Cold start is fail-closed: only an ENROLLED git worktree renders rules at all.
function mkRepo(): string {
  const d = mkdtempSync(join(tmpdir(), "llmwiki-authoring-"));
  tmps.push(d);
  return enrollRepo(makeGitRepo(join(d, "repo")));
}

afterEach(() => {
  _resetForTests();
  resetEnrollmentCache();
  if (savedLang === undefined) delete process.env.LLMWIKI_LANG;
  else process.env.LLMWIKI_LANG = savedLang;
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("English rules authorize wiki authoring by a commit request or an explicit save only", () => {
  process.env.LLMWIKI_LANG = "en";
  const repo = mkRepo();
  ensureSkeleton(repo);
  const cs = buildContext(repo);

  expect(cs).toContain("Create, edit, or delete wiki knowledge only when the user asks for a commit or a save");
  expect(cs).toContain("For a commit, write only the short memo described in that turn");
  expect(cs).toContain("only when running a save command");
  expect(cs).toContain("/wiki-save");
  expect(cs).toContain("/wiki-deep");
  expect(cs).toContain("A suggestion is not authorization");
  expect(cs).toContain("llmwiki conventions");
});

// The compression is only honest if the detail it removed still reaches the session that needs
// it. The cold start hands off to /wiki-save; this pins that the handoff target actually carries
// the close-out semantics the cold start used to spell out.
test("the close-out detail the cold start defers to lives in the wiki-save skill", () => {
  for (const p of ["skills/wiki-save/SKILL.md", "skill/wiki-save.md"]) {
    const body = readFileSync(new URL(`../${p}`, import.meta.url), "utf-8");
    expect(body, `${p} must carry the authoring contract`).toContain("doesn't hand-write the wiki");
    expect(body, `${p} must keep authorship with the LLM`).toContain("The LLM writes all categories");
  }
});

test("Korean rules authorize wiki authoring by a commit request or an explicit save only", () => {
  process.env.LLMWIKI_LANG = "ko";
  const repo = mkRepo();
  ensureSkeleton(repo);
  const cs = buildContext(repo);

  expect(cs).toContain("위키 지식은 사용자가 커밋이나 저장(/wiki-save, /wiki-deep 등)을 요청했을 때만 만들거나 고치거나 지운다");
  expect(cs).toContain("커밋 요청에는 그 턴에 안내되는 짧은 메모만 쓴다");
  expect(cs).toContain("저장 명령을 쓸 때만");
  expect(cs).toContain("/wiki-save");
  expect(cs).toContain("/wiki-deep");
  expect(cs).toContain("제안만으로는 허가되지 않는다");
  expect(cs).toContain("llmwiki conventions");
});

// The rule for changes only ("scan decisions and insights") left out most of what requests need: of
// the pages two raters called necessary, 83% were milestones or topics, and most requests were
// questions. On 20 unseen real requests an agent read a needed page 7 times without llmwiki, 28 of
// 40 times with page suggestions on every prompt, 30 of 40 with this rule alone (2026-12-22).
test("rule 1 has the agent find the topic among the titles, then surfaces a conflict", () => {
  for (const lang of ["en", "ko"] as const) {
    process.env.LLMWIKI_LANG = lang;
    const repo = mkRepo();
    ensureSkeleton(repo);
    const rule1 = buildContext(repo).split("\n").find((l) => l.startsWith("1) ")) ?? "";
    const at = [renderRuleTitleScan(lang), lang === "en" ? "Read the relevant section before using" : "관련 절을 Read하고", lang === "en" ? "If a request conflicts" : "요청이 위키의 결정·실패와 어긋나면"].map((s) => rule1.indexOf(s));
    expect(at.every((x) => x > 0), lang).toBe(true);
    expect([...at].sort((a, b) => a - b), lang).toEqual(at);
  }
});

test("rule 1 surfaces a conflict with a recorded decision or failure before changing anything", () => {
  for (const [lang, clause] of [
    ["en", "If a request conflicts with a decision or failure in the wiki, open your answer with what it says, why, and whether it still holds, before changing anything."],
    ["ko", "요청이 위키의 결정·실패와 어긋나면 바꾸기 전에 내용·이유와 지금도 유효한지를 답의 첫 부분에 알린다."],
  ] as const) {
    process.env.LLMWIKI_LANG = lang;
    const repo = mkRepo();
    ensureSkeleton(repo);
    const rule1 = buildContext(repo).split("\n").find((l) => l.startsWith("1) "));
    expect(rule1, lang).toContain(clause);
  }
});

// Every session pays for the WHOLE cold start, so the ceiling is on all of it, not on the two rule
// lines: a budget that only added those up let eight extra header characters through. The pre-memo
// sizes were measured on the same stock skeleton, minus what differs per machine (the repository
// path, and the notice telling a changed clone to re-run setup.sh). The ceiling was 250 until rule 1
// also had to say how to find the topic's pages (2026-12-22). That sentence replaced suggestions on
// every prompt, 2.4 KB each on average.
test("the whole cold start stays within 470 bytes of its pre-memo size", () => {
  for (const [lang, before] of [["ko", 1199], ["en", 1098]] as const) {
    process.env.LLMWIKI_LANG = lang;
    const repo = mkRepo();
    ensureSkeleton(repo);
    const text = buildContext(repo).split("\n").filter((l) => !l.includes("setup.sh")).join("\n")
      .replaceAll(realpathSync(repo), "<repo>").replaceAll(repo, "<repo>");
    expect(text).toContain("<repo>/docs/wiki/");
    expect(Buffer.byteLength(text), lang).toBeLessThanOrEqual(before + 470);
  }
});

test("read injection leaves answered review items and all saved knowledge unchanged", async () => {
  const repo = mkRepo();
  ensureSkeleton(repo);
  const wiki = join(repo, "docs/wiki");
  writeFileSync(join(wiki, "0_review/answered.md"), "---\ntitle: Accepted direction\n---\nQ. Change the policy?\nA. Yes.\n\nDraft: write the new policy.\n");
  writeFileSync(join(wiki, "3_decision/retries.md"), '---\ntitle: Retry policy\nx-llmwiki: { applies_to: ["src/**"], rule: "Keep retry identifiers stable" }\n---\n\nRetry identifiers stay stable across calls.\n');
  const snapshot = (): Record<string, string> => Object.fromEntries(
    readdirSync(wiki, { recursive: true, withFileTypes: true })
      .filter(e => e.isFile())
      .map(e => [join(e.parentPath, e.name), readFileSync(join(e.parentPath, e.name), "utf8")]),
  );
  const before = snapshot();
  for (const lang of ["en", "ko"]) {
    process.env.LLMWIKI_LANG = lang;
    const context = buildContext(repo);
    expect(context).toContain("Accepted direction");
    expect(context).toContain("Do not apply or delete");
    expect(context).not.toContain("finalize its 'Draft'");
    buildTurnContext(repo, "retry policy identifiers");
    await loadEditRules(repo);
    expect(snapshot()).toEqual(before);
  }
});
