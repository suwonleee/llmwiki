// What a request gets by default (engine/turncontext.ts): nothing that merely shares its words.
//
// Measured 2026-12-22 on 64 requests one person really typed, judged blind: of the pages picked by
// shared words 22% were any use, the needed page was among them for 6 of 27 requests, and 100
// requests typed in other projects still got pages 87-90% of the time in each of three wikis.
// Conversational words did it: rare in a wiki, so weighted above the topic, and present wherever a
// page quotes someone. Finding the topic is left to the agent (config.renderRuleTitleScan).
import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WikiIndex } from "../src/engine/db.ts";
import { _turnStatePath, buildTurnContext } from "../src/engine/turncontext.ts";
import { _saveNudgeDir } from "../src/engine/save-nudge.ts";

const KEYS = ["LLMWIKI_LANG", "LLMWIKI_TURN_PAGES", "LLMWIKI_TURN_COMMITS", "LLMWIKI_TURN_ABSENT"] as const;
const saved = KEYS.map((k) => process.env[k]);
const cleanup: string[] = [];
beforeEach(() => {
  for (const k of KEYS) delete process.env[k]; // the suite's preload turns the old channels on
  process.env.LLMWIKI_LANG = "ko";
});
afterEach(() => {
  KEYS.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
  for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
});

let serial = 0;
/** A repository with 24 pages: one quotes a person's way of speaking, one declares its own trigger. */
function project() {
  const root = mkdtempSync(join(tmpdir(), "llmwiki-topic-only-"));
  const session = `${root}-${serial++}`;
  cleanup.push(root, _turnStatePath(root, session), _saveNudgeDir(root, session));
  const git = (...a: string[]) => spawnSync("git", ["-C", root, "-c", "core.hooksPath=/dev/null", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a]);
  spawnSync("git", ["init", "-q", root]);
  const page = (rel: string, title: string, body: string, extra = "") => {
    mkdirSync(join(root, "docs/wiki", rel, ".."), { recursive: true });
    writeFileSync(join(root, "docs/wiki", rel), `---\ntitle: ${title}\ndescription: ${title}\ndate: 2026-01-01\ntags: [a, b]\nstatus: stable\n${extra}---\n\n${body}\n`);
  };
  for (let i = 0; i < 22; i++) page(`5_topic/filler-${i}.md`, `주제 ${i} 정리`, `정렬 규칙 ${i}번을 설명한다. `.repeat(6));
  page("3_decision/input.md", "입력 경로는 하나로 모은다", '사람의 말: "이 부분도 같이 옮겨두면 좋을 것 같거든? 어떨까?" 그래서 하나로 모았다. '.repeat(3));
  page("3_decision/outbound.md", "외부 요청 규칙", "막힌 적이 있다.", 'x-llmwiki: { rule: "외부 httpx 요청에는 User-Agent를 넣는다", recall: ["크롤러 요청이 차단된다"] }\n');
  git("add", "-A");
  git("commit", "-q", "-m", "feat: 입력 경로를 하나로 옮기는 정리 작업, 같거든 어떨까");
  new WikiIndex(root).indexAll();
  return { root, session };
}

test("words a request happens to share with a page bring up nothing", () => {
  const { root, session } = project();
  for (const prompt of ["크론 작업은 삭제해도 될 것 같거든? 어떨까?", "정렬 규칙을 설명해줘", "입력 경로 정리 작업을 다시 봐줘"])
    expect(buildTurnContext(root, prompt, session), prompt).toBe("");
});

test("a page that says which requests it is for still arrives, with its rule", () => {
  const { root, session } = project();
  const out = buildTurnContext(root, "크롤러가 httpx 요청에서 차단된다. 고쳐줘", session);
  expect(out).toContain("docs/wiki/3_decision/outbound.md");
  expect(out).toContain("User-Agent를 넣는다");
  expect(out).not.toContain("3_decision/input.md");
  expect(out).not.toContain("관련 커밋");
});

test("a declared page is also named by its tag, but not by words that only its body shares", () => {
  const { root, session } = project();
  writeFileSync(join(root, "docs/wiki/3_decision/billing.md"), '---\ntitle: 청구 주기\ndescription: 청구 주기\ndate: 2026-01-01\ntags: [subscription, invoice]\nstatus: stable\nx-llmwiki: { rule: "청구일은 매월 1일로 고정한다" }\n---\n\n사람의 말: "이건 그냥 놔둬도 괜찮을 것 같거든?"\n');
  new WikiIndex(root).indexAll();
  expect(buildTurnContext(root, "subscription invoice 만드는 부분을 봐줘", session)).toContain("매월 1일로 고정한다");
  expect(buildTurnContext(root, "이건 놔둬도 괜찮을 것 같거든?", `${session}-b`)).toBe("");
  cleanup.push(_turnStatePath(root, `${session}-b`), _saveNudgeDir(root, `${session}-b`));
});

test("both channels can be switched back on", () => {
  const { root, session } = project();
  const prompt = "입력 경로를 하나로 옮기는 정리 작업, 같거든 어떨까";
  process.env.LLMWIKI_TURN_PAGES = "on";
  expect(buildTurnContext(root, prompt, `${session}-p`)).toContain("docs/wiki/3_decision/input.md");
  delete process.env.LLMWIKI_TURN_PAGES;
  process.env.LLMWIKI_TURN_COMMITS = "on";
  const commits = buildTurnContext(root, prompt, `${session}-c`);
  expect(commits).toContain("관련 커밋");
  expect(commits).not.toContain("docs/wiki/3_decision/input.md");
  cleanup.push(_turnStatePath(root, `${session}-p`), _turnStatePath(root, `${session}-c`), _saveNudgeDir(root, `${session}-p`), _saveNudgeDir(root, `${session}-c`));
});

test("a question about something the project never mentions still says so; a harness notice does not", () => {
  const { root, session } = project();
  expect(buildTurnContext(root, "Terraform 상태 파일은 어디에 두고 있어?", session)).toContain("terraform");
  for (const notice of ["[SYSTEM NOTIFICATION - NOT USER INPUT]\nBackground task Bqd5Lobvr finished?", "<task-notification>\n<task-id>Bqd5Lobvr</task-id>\n</task-notification>"])
    expect(buildTurnContext(root, notice, session), notice).toBe("");
});

test("the commit memo does not depend on the retrieval channels", () => {
  const { root, session } = project();
  const out = buildTurnContext(root, "정렬 규칙을 고치고 커밋해줘", session);
  expect(out.startsWith("[llmwiki 커밋 메모]")).toBe(true);
  expect(out.split("\n")).toHaveLength(1);
});
