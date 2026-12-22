// The commit-turn memo note (engine/commit-memo.ts). A rule read once at session start was buried
// by commit time — one harness wrote no memo at all, another ran the whole save procedure for one —
// so the instruction is delivered in the turn that asks for the commit, and only there.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { commitMemoLine, isCommitRequest, isShortMemo, memoTargets } from "../src/engine/commit-memo.ts";
import { CONFIGS_DIR, _resetForTests, defaults } from "../src/engine/config.ts";
import { WikiIndex } from "../src/engine/db.ts";
import { Linter, type WikiIndexLike } from "../src/engine/lint.ts";
import { _saveNudgeDir } from "../src/engine/save-nudge.ts";
import { _turnStatePath, buildTurnContext } from "../src/engine/turncontext.ts";

const cleanup: string[] = [];
const saved = { lang: process.env.LLMWIKI_LANG, nudge: process.env.LLMWIKI_SAVE_NUDGE };
const restore = (key: string, value: string | undefined) => {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};
afterEach(() => {
  for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
  restore("LLMWIKI_LANG", saved.lang);
  restore("LLMWIKI_SAVE_NUDGE", saved.nudge);
  _resetForTests();
});

let serial = 0;
function fixture(lang: "ko" | "en" = "ko", opts: { wiki?: boolean } = {}) {
  process.env.LLMWIKI_LANG = lang;
  delete process.env.LLMWIKI_SAVE_NUDGE;
  const root = mkdtempSync(join(tmpdir(), "llmwiki-commit-memo-"));
  spawnSync("git", ["init", "-q", root]); // a memo goes into a commit, so git has a say
  if (opts.wiki !== false) mkdirSync(join(root, "docs/wiki"), { recursive: true });
  const session = `${root}-session-${serial++}`;
  cleanup.push(root, _saveNudgeDir(root, session), _turnStatePath(root, session));
  return { root, session };
}
/** Give `root` its own category config, resolved the way a team's configs/ folder is. */
function configure(root: string, toml: string, appliesTo = true) {
  const clone = mkdtempSync(join(tmpdir(), "llmwiki-commit-memo-clone-"));
  cleanup.push(clone);
  mkdirSync(join(clone, CONFIGS_DIR));
  writeFileSync(join(clone, CONFIGS_DIR, "team.toml"), `${appliesTo ? `applies_to = [${JSON.stringify(root)}]\n` : ""}${toml}`);
  _resetForTests(clone);
}
const category = (dir: string, domain: string, review: "human" | "model", extra = "") =>
  `[[category]]\ndir = "${dir}"\ndomain = "${domain}"\nreview = "${review}"\nguide = "g"\n${extra}\n`;
const memoLines = (out: string) => out.split("\n").filter((l) => /^\[llmwiki (?:커밋 메모|commit memo)\]/.test(l));

const FULL_KO =
  "[llmwiki 커밋 메모] 사용자가 커밋을 요청한 경우에만: 새로 정한 규칙, 이유 있는 선택, 다시 겪으면 안 되는 실패가 있으면 docs/wiki/3_decision 또는 docs/wiki/4_insight에 10줄 이내로 적어 같은 커밋에 넣어라. `# 제목`과 본문만 쓰고 다른 위키 절차는 밟지 마라. 파일 이름에 결론을 쓴다. 같은 주제의 페이지가 있으면 새로 만들지 말고 그 페이지를 고치고(`rule:`과 current-state.md의 같은 규칙도), 뒤집힌 결정은 이전 내용과 바꾼 이유를 한 줄로 남겨라. 특정 파일만 커밋하라고 했거나 위키 수정을 막았거나 남길 것이 없으면 쓰지 마라.";

describe("which prompts ask for a commit", () => {
  const cases: [string, boolean][] = [
    // Korean — asks
    ["끝나면 커밋해줘. 푸시는 하지 마", true],
    ["앞으로 10초씩 되감아줘. 버튼도 같이 바꾸고 끝나면 커밋해줘", true],
    ["커밋해", true],
    ["커밋 해주세요", true],
    ["테스트 통과하면 커밋까지 부탁해", true],
    ["버그 고치고 커밋", true],
    ["커밋하고 푸시해줘", true],
    ["커밋, 푸시해줘", true],
    ["커밋/푸시까지 진행해줘", true],
    ["커밋하고 푸시는 하지 마", true],
    ["이 변경은 커밋 남겨줘", true],
    ["정리해서 commit 해줘", true],
    ["src/player.ts 고치고 커밋해줄래?", true],
    ["이제 커밋해도 돼.", true],
    ["아직 커밋하지 마. 테스트가 통과하면 커밋해줘", true],
    ["커밋해줘. 단, lock 파일은 커밋하지 마", true],
    ["작업 끝나면 커밋하고 알려줘", true],
    ["커밋 메시지는 한국어로 써서 커밋해줘", true],
    // … the step after the commit carries the verb, or the verb is a helper form
    ["커밋 후 배포까지 부탁할게", true],
    ["다 됐네. 커밋 후에 메인으로 푸시해", true],
    ["커밋 하고 다음 화면으로 넘어가자", true],
    ["여기까지 커밋해두고 정렬 기능 시작해줘", true],
    ["푸시는 하지 말고 커밋만 해줘", true],
    ["로컬 커밋만 해놔줄래? 푸시는 하지 말고", true],
    ["커밋하고 푸시 진행해줄래?", true],
    ["원격에 없으면 커밋 후 올려줘", true],
    ["커밋 앤 푸시 해줄 수 있어?", true],
    ["커밋이랑 태그도 해주면 좋겠어", true],
    ["커밋 -> 푸시 순서로 진행해줘", true],
    ["열려 있는 PR에 커밋 추가해줄래?", true],
    ["아이콘 파일도 커밋에 포함해줘", true],
    ["커밋 먼저 해주고 로그인 화면을 봐줘", true],
    ["단계마다 로컬 커밋, 푸시 금지", true],
    ["이 폴더에서만 고치고 커밋한다. push 금지", true],
    ["지적한 두 줄만 고쳐서 커밋하면 되지 않을까", true],
    ["커밋한 다음 결과를 알려줘", true],
    ["커밋 메시지 규칙 지켜서 커밋 진행해줘", true],
    ["커밋 푸시 ㄱㄱ", true],
    ["커밋 푸시까지", true],
    ["일단 커밋", true],
    ["여기서 한 번 커밋했으면 좋겠어", true],
    ["배포 말고 커밋만", true],
    ["커밋 처리해줘", true],
    ["커밋 작업까지 마무리해줘", true],
    ["끝난 변경은 커밋할 것", true],
    ["커밋부터 하고 시작해", true],
    ["커밋 하나 찍고 넘어가자", true],
    ["변경 사항 커밋 바랍니다", true],
    ["나머지는 내가 볼 테니 커밋은 맡아줘", true],
    ["커밋 한번 해줘", true],
    ["확인됐으면 커밋하면 돼", true],
    ["이 정도면 커밋해도 될 것 같아", true],
    ["슬슬 커밋해야 할 것 같아", true],
    ["아직 커밋 안 했으면 해줘", true],
    ["커밋 컨벤션 맞춰서 올려줘", true],
    ["커밋할 때마다 진행 상황을 한 줄 남겨줘", true],
    // Korean — does not
    ["커밋하고 나서 생긴 버그 고쳐줘", false],
    ["커밋해도 돼?", false],
    ["커밋하기 전에 보여줘", false],
    ["커밋은 하지 말고 PR 설명만 써줘", false],
    ["커밋은 하지 마", false],
    ["커밋하지 말고 diff만 보여줘", false],
    ["커밋 없이 수정만 해줘", false],
    ["커밋, 푸시는 하지 마세요", false],
    ["수정해줘. 커밋은 내가 할게", false],
    ["커밋해줘. 아니, 커밋은 내가 할게.", false],
    ["수정, 커밋, 푸시 하지 마", false],
    ["커밋 메시지만 영어로 해줘", false],
    ["커밋 메시지 만들어줘", false],
    ["커밋 메시지 작성해서 커밋해줘", true],
    ["llmwiki okf --commit 실행해줘", false],
    ["커밋해줘. 아니다, 커밋하지 마", false],
    ["마지막 커밋 보여줘", false],
    ["커밋 메시지 규칙이 뭐야", false],
    ["커밋 메시지만 써줘", false],
    ["어제 커밋한 내용을 요약해줘", false],
    ["커밋할 때 훅이 왜 실패해?", false],
    ["커밋해야 하나?", false],
    ["방금 커밋했어?", false],
    ["커밋 취소해줘", false],
    ['"끝나면 커밋해줘"라는 문장을 판정하는 테스트를 추가해줘', false],
    ["커밋 후 푸시했나?", false],
    ["어제 작업은 커밋하고 푸시된 거 맞아?", false],
    ["커밋돼 있는지 확인해줘", false],
    ["벌써 커밋했다는 거지?", false],
    ["커밋되면 알려줘", false],
    ["커밋들 푸시해줄래?", false],
    ["최근 커밋을 가져와서 충돌을 봐줘", false],
    ["커밋 규칙을 짧게 바꿔줘", false],
    ["커밋 1a2b3c4d 내용을 설명해줘", false],
    ["코드 수정·커밋·푸시 금지", false],
    ["조사만 한다. 커밋하지 않는다", false],
    ["미커밋 변경은 그대로 둬", false],
    ["PR이나 커밋은 아직 안 할 거야", false],
    ["커밋은 리뷰어가 확인한 뒤 합니다", false],
    ["그 커밋은 없애줘", false],
    ["커밋만 하면 되나?", false],
    ["이미 커밋해 둔 거야", false],
    ["커밋 후 화면이 이상해", false],
    ["커밋 템플릿 만들어줘", false],
    ["커밋은 빼고 해줘", false],
    ["커밋은 나중에 해줘", false],
    ["커밋 말고 패치 파일로 줘", false],
    ["커밋 가능한 상태로 만들어줘", false],
    ["커밋 규칙을 지킨 게 맞아?", false],
    // … a withdrawal stands, whatever time word it carries and whatever is explained after it
    ["커밋해줘. 정정할게, 이번에는 커밋하지 마.", false],
    ["커밋해줘. 아, 오늘은 커밋하지 마", false],
    ["커밋해줘. 아니다, 커밋은 보류", false],
    ["다 되면 커밋해줘. 음, 커밋은 취소할게", false],
    ["커밋 후 되돌리는 방법만 알려줘.", false],
    ["커밋하지 마. 대신 커밋 후 절차를 설명해줘", false],
    ["커밋해줘. 문서 폴더는 커밋하지 마", true],
    ["커밋하고 바뀐 이유를 설명해줘", true],
    // English — asks
    ["Fix the bug and commit it", true],
    ["commit", true],
    ["Please commit these changes.", true],
    ["When the tests pass, commit. Do not push.", true],
    ["Update the docs, then commit and push", true],
    ["Can you commit this?", true],
    ["go ahead and commit", true],
    ["Make a commit for the parser change", true],
    ["Commit without pushing", true],
    ["Don't commit yet. Once the tests are green, commit it.", true],
    ["Commit the fix, but do not commit the lockfile", true],
    ["/commit", true],
    ["Don't forget to commit", true],
    ["Looks good, commit and open a PR", true],
    ["I want you to commit this in two steps", true],
    ["Run the formatter before you push, and commit the result", true],
    ["Explain the change and commit it", true],
    ["Commit it, but do not commit config/local.json", true],
    // English — does not
    ["Commit/push this fix", true],
    ["Read commit/push.md", false],
    ["수정만 해줘. commit/push는 내가 할게", false],
    ["Can you show the diff and make a commit?", true],
    ["Do not edit, commit, push, install or run setup.", false],
    ["/commit\nActually, do not commit.", false],
    // as `opencode run` hands it over
    ['"`src/a.ts` 고치고 커밋해줘. 이유는 \\"느려서\\"야"', true],
    ['"\\"commit\\" 버튼 색을 바꿔줘"', false],
    ["테스트만 돌려줘. commit/push/배포/외부 전송 금지", false],
    ["Do not push and only commit locally", true],
    ["Don't worry, commit it", true],
    ["Commit it. Actually, do not commit the changes.", false],
    ["Do not edit, commit, or push.", false],
    ["Don't edit files, commit or push anything", false],
    ["Do not push, or commit", false],
    ["Can you explain git commit --amend?", false],
    ["Run llmwiki okf . --commit", false],
    ["Do NOT commit. Instead, explain what git commit does.", false],
    ["Explain git commit --amend.", false],
    ["Commit it. On second thought, skip the commit.", false],
    ["Do not commit. Show me how to commit with a sign-off", false],
    ["The first commit added the parser", false],
    ["https://example.com/app/-/commit/1a2b3c4d5e fails, look into it", false],
    ["Read-only: no edits, do not git commit/push", false],
    ["Never commit secrets. Fix the test.", false],
    ["Should I commit this?", false],
    ["commit 3f2a1b broke the build", false],
    ["Do not commit", false],
    ["Fix it but do not commit", false],
    ["Refactor this without committing", false],
    ["Please don't stage and commit anything", false],
    ["Commit it. Actually, do not commit.", false],
    ["Show me the last commit", false],
    ["What is the commit message convention?", false],
    ["Write a commit message for this diff", false],
    ["How do I commit only one file?", false],
    ["Why did the commit hook fail?", false],
    ["Summarize what was committed yesterday", false],
    ["Document the save and commit flow", false],
    // Neither
    ["", false],
    ["테스트 돌려줘", false],
    ["Run the tests", false],
    ["Fix the parser:\n```sh\ngit add . && commit it\n```", false],
  ];
  for (const [prompt, expected] of cases)
    test(`${expected ? "asks " : "other"} · ${JSON.stringify(prompt)}`, () => expect(isCommitRequest(prompt)).toBe(expected));

  test("a long prompt is judged in linear time", () => {
    const started = performance.now();
    isCommitRequest("커밋 푸시 commit and ".repeat(20_000));
    isCommitRequest(`커밋${" ".repeat(200_000)}x`);
    isCommitRequest(`커밋${"&".repeat(58)}\n`.repeat(500));
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("the commit-turn note", () => {
  test("carries the agreed Korean wording, on its own line", () => {
    const { root, session } = fixture("ko");
    expect(memoLines(buildTurnContext(root, "끝나면 커밋해줘. 푸시는 하지 마", session))).toEqual([FULL_KO]);
  });

  test("carries the same clauses in English", () => {
    const { root, session } = fixture("en");
    const [line = ""] = memoLines(buildTurnContext(root, "Fix it and commit", session));
    for (const clause of ["a new rule", "a reasoned choice", "a failure not to repeat", "docs/wiki/3_decision or docs/wiki/4_insight", "10 lines or fewer", "same commit", "`# title` and body", "no other wiki procedure", "conclusion as the file name", "edit that page instead of adding a new one", "overturned decision", "write nothing"])
      expect(line).toContain(clause);
  });

  // Measured with two agents: told only to "edit" the page on the topic, they added a new one every
  // time (0 of 8 edited); told not to add one, they edited it every time (6 of 6).
  test("the full note rules out a new page on a topic that has one, whichever folders it names", () => {
    for (const [lang, clause] of [["ko", "새로 만들지 말고 그 페이지를 고"], ["en", "edit that page instead of adding a new one"]] as const)
      for (const toml of ["", category("2_adr", "decision", "model"), category("1_work", "work", "model") + category("3_learn", "insight", "model")]) {
        const { root, session } = fixture(lang);
        if (toml) configure(root, toml);
        expect(memoLines(buildTurnContext(root, "commit it", session))[0], `${lang} ${toml}`).toContain(clause);
      }
  });

  // The prompt is judged by patterns, and patterns miss. Both notes therefore carry the conditions
  // themselves, so a note that slips out still tells the agent when not to write.
  test("both notes say when not to write", () => {
    for (const [lang, prompt, clauses] of [
      ["ko", "커밋해줘", ["사용자가 커밋을 요청한 경우에만", "특정 파일만 커밋하라고 했거나", "위키 수정을 막았", "쓰지 마라"]],
      ["en", "commit it", ["Only if the user asked for a commit", "commit only certain files", "ruled out wiki edits"]],
    ] as const) {
      const { root, session } = fixture(lang);
      for (const turn of ["full", "short"]) {
        const [line = ""] = memoLines(buildTurnContext(root, prompt, session));
        for (const clause of clauses) expect(line, `${lang} ${turn}`).toContain(clause);
      }
    }
  });

  test("is silent for a withdrawn commit and for a commit that rules out the wiki", () => {
    for (const prompt of [
      // prompts that once slipped through
      "커밋해줘. 정정할게, 이번에는 커밋하지 마.",
      "Commit it. Actually, do not commit the changes.",
      "Do NOT commit. Instead, explain what git commit does.",
      "커밋 후 되돌리는 방법만 알려줘.",
      "Explain git commit --amend.",
      "코드는 커밋해줘. 위키는 절대 수정하지 마.",
      "Please commit only src/main.ts. Do not touch the wiki.",
      // the same ban in other words
      "위키 건드리지 말고 커밋해줘",
      "`docs/wiki`는 그대로 두고 커밋해줘",
      "위키 빼고 커밋해줘",
      "커밋해줘. 위키 갱신은 안 해도 돼",
      "위키 메모 없이 커밋해줘",
      "위키를 고치면 안 돼. 나머지만 커밋해줘",
      "Commit it without changing docs/wiki",
      "Commit it, no wiki changes",
      "Commit this and leave the wiki alone",
      "Commit it. No edits to the wiki.",
      "Commit it, but leave out the wiki",
      "Commit it. Leave out the wiki memo.",
    ]) {
      const { root, session } = fixture("ko");
      expect(memoLines(buildTurnContext(root, prompt, session)), prompt).toEqual([]);
    }
  });

  test("still speaks when the wiki is mentioned but not ruled out", () => {
    for (const prompt of ["위키에 정리하고 커밋해줘. 푸시는 하지 마", "Update the wiki and commit. Do not push.", "위키 문구를 고치고 커밋해줘", "위키 검색이 동작하지 않아서 고쳤어. 커밋해줘", "위키 링크가 안 된다. 고치고 커밋해줘",
      // asked for, in the negative
      "커밋해줘. 위키도 잊지 말고 남겨줘", "위키 메모도 빼먹지 말고 커밋해줘", "Commit this and don't forget the wiki memo", "Please commit the fix and leave a wiki memo"]) {
      const { root, session } = fixture("ko");
      expect(memoLines(buildTurnContext(root, prompt, session)), prompt).toHaveLength(1);
    }
  });

  test("a ban on the wiki does not bring up the save hint either", () => {
    const { root, session } = fixture("ko");
    for (let i = 0; i < 7; i++) buildTurnContext(root, i ? `계속 ${i}` : "앞으로 재시도 정책을 쓰자", session);
    expect(buildTurnContext(root, "커밋도 위키 저장도 하지 마", session)).not.toContain("save hint");
  });

  // "As noted earlier" is only true while the earlier note still names the right folders.
  test("a session whose memo folders changed gets the full note again", () => {
    const { root, session } = fixture("ko");
    configure(root, category("2_adr", "decision", "model") + category("3_learn", "insight", "human"));
    expect(memoLines(buildTurnContext(root, "커밋해줘", session))[0]).toContain("docs/wiki/2_adr에");
    configure(root, category("2_adr", "decision", "human") + category("3_learn", "insight", "model"));
    const [changed = ""] = memoLines(buildTurnContext(root, "커밋해줘", session));
    expect(changed).toContain("docs/wiki/3_learn에");
    expect(changed).not.toContain("결정"); // decisions are a person's here, overturned ones included
    expect(memoLines(buildTurnContext(root, "커밋해줘", session))[0]).toContain("앞 안내대로");
  });

  test("stays within 700 bytes, and within 210 from the second request on", () => {
    for (const [lang, prompt] of [["ko", "커밋해줘"], ["en", "commit it"]] as const) {
      const { root, session } = fixture(lang);
      const [first = ""] = memoLines(buildTurnContext(root, prompt, session));
      const [second = ""] = memoLines(buildTurnContext(root, prompt, session));
      const [third = ""] = memoLines(buildTurnContext(root, prompt, session));
      expect(Buffer.byteLength(first)).toBeGreaterThan(200);
      expect(Buffer.byteLength(first)).toBeLessThanOrEqual(700);
      expect(second).not.toBe("");
      expect(Buffer.byteLength(second)).toBeLessThanOrEqual(210);
      expect(third).toBe(second);
    }
  });

  test("another session, or a session whose state cannot be written, gets the full note", () => {
    const { root, session } = fixture("ko");
    buildTurnContext(root, "커밋해줘", session);
    expect(memoLines(buildTurnContext(root, "커밋해줘", `${session}-other`))).toEqual([FULL_KO]);
    cleanup.push(_saveNudgeDir(root, `${session}-other`), _turnStatePath(root, `${session}-other`));

    const blocked = fixture("ko");
    symlinkSync(blocked.root, _saveNudgeDir(blocked.root, blocked.session));
    for (let i = 0; i < 2; i++) expect(memoLines(buildTurnContext(blocked.root, "커밋해줘", blocked.session))).toEqual([FULL_KO]);
    for (let i = 0; i < 2; i++) expect(memoLines(buildTurnContext(blocked.root, "커밋해줘", ""))).toEqual([FULL_KO]);
  });

  test("is silent for other prompts, refusals, save commands and the off switch", () => {
    const { root, session } = fixture("ko");
    for (const prompt of ["마지막 커밋 보여줘", "커밋하지 말고 고쳐줘", "/wiki-save 끝나면 커밋해줘", "$wiki-deep then commit it"])
      expect(memoLines(buildTurnContext(root, prompt, session)), prompt).toEqual([]);
    process.env.LLMWIKI_SAVE_NUDGE = "off";
    expect(memoLines(buildTurnContext(root, "커밋해줘", session))).toEqual([]);
  });

  // OpenCode rebuilds its context for every request, so "as noted earlier" would point at nothing.
  test("a harness that forgets the last turn gets the full note every time", () => {
    const { root, session } = fixture("ko");
    for (let i = 0; i < 3; i++) {
      const turn = buildTurnContext(root, "커밋해줘", session, { forgets: true });
      expect(commitMemoLine(turn)).toBe(FULL_KO);
    }
    expect(commitMemoLine(buildTurnContext(root, "마지막 커밋 보여줘", session, { forgets: true }))).toBe("");
  });

  // Told to put a page from an ignored wiki into the commit, one agent force-added it in 3 of 3 runs:
  // what someone kept out of the repository would have been pushed with the next `git push`.
  test("asks for no memo where git keeps the wiki out of commits", () => {
    for (const rule of ["docs/", "docs/wiki/", "docs/wiki/**", "*.md"]) {
      const { root, session } = fixture("ko");
      writeFileSync(join(root, ".gitignore"), `${rule}\n`);
      expect(memoLines(buildTurnContext(root, "커밋해줘", session)), rule).toEqual([]);
      expect(memoTargets(root), rule).toEqual({});
    }
    const local = fixture("en"); // the person's own exclude file counts like the shared one
    mkdirSync(join(local.root, ".git/info"), { recursive: true });
    writeFileSync(join(local.root, ".git/info/exclude"), "docs/wiki/\n");
    expect(memoLines(buildTurnContext(local.root, "commit it", local.session))).toEqual([]);

    const nested = fixture("ko"); // the wiki is a repository of its own
    spawnSync("git", ["init", "-q", join(nested.root, "docs/wiki")]);
    expect(memoLines(buildTurnContext(nested.root, "커밋해줘", nested.session))).toEqual([]);

    const plain = fixture("ko"); // git has no answer
    rmSync(join(plain.root, ".git"), { recursive: true });
    expect(memoLines(buildTurnContext(plain.root, "커밋해줘", plain.session))).toEqual([]);
  });

  test("one ignored folder leaves the other, and an exception to the rule counts", () => {
    const { root, session } = fixture("ko");
    writeFileSync(join(root, ".gitignore"), "docs/wiki/3_decision/\n");
    const [line = ""] = memoLines(buildTurnContext(root, "커밋해줘", session));
    expect(line).toContain("docs/wiki/4_insight에");
    expect(line).not.toContain("3_decision");
    writeFileSync(join(root, ".gitignore"), "docs/wiki/*\n!docs/wiki/3_decision/\n");
    const [other = ""] = memoLines(buildTurnContext(root, "커밋해줘", session));
    expect(other).toContain("docs/wiki/3_decision에");
    expect(other).not.toContain("4_insight");
  });

  // Writing through a link can leave the repository, and git would not add what lands there.
  test("never points at a linked folder; one that does not exist yet is fine", () => {
    const outside = mkdtempSync(join(tmpdir(), "llmwiki-commit-memo-outside-"));
    cleanup.push(outside);
    const { root, session } = fixture("ko");
    symlinkSync(outside, join(root, "docs/wiki/3_decision"));
    const [line = ""] = memoLines(buildTurnContext(root, "커밋해줘", session));
    expect(line).toContain("docs/wiki/4_insight에");
    expect(line).not.toContain("3_decision");
    symlinkSync(outside, join(root, "docs/wiki/4_insight"));
    expect(memoLines(buildTurnContext(root, "커밋해줘", session))).toEqual([]);
  });

  test("needs a wiki folder", () => {
    const { root, session } = fixture("ko", { wiki: false });
    expect(memoLines(buildTurnContext(root, "커밋해줘", session))).toEqual([]);
  });

  test("names the configured folder and only the content that folder may hold", () => {
    const only = fixture("ko");
    configure(only.root, category("1_vote", "decision", "human") + category("3_learn", "insight", "model"));
    const [lesson = ""] = memoLines(buildTurnContext(only.root, "커밋해줘", only.session));
    expect(lesson).toContain("docs/wiki/3_learn에");
    expect(lesson).toContain("다시 겪으면 안 되는 실패");
    expect(lesson).not.toMatch(/규칙|선택|1_vote/);

    const other = fixture("en");
    configure(other.root, category("2_adr", "decision", "model") + category("5_check", "insight", "human"));
    const [decision = ""] = memoLines(buildTurnContext(other.root, "commit it", other.session));
    expect(decision).toContain("docs/wiki/2_adr");
    expect(decision).toMatch(/new rule.*reasoned choice/);
    expect(decision).not.toMatch(/a failure not|5_check/);

    const shared = fixture("ko"); // one folder for both kinds is named once
    configure(shared.root, category("1_notes", "memo", "model", 'aliases = ["decision", "lesson"]'));
    const [both = ""] = memoLines(buildTurnContext(shared.root, "커밋해줘", shared.session));
    expect(both).toContain("다시 겪으면 안 되는 실패가 있으면 docs/wiki/1_notes에 10줄");
  });

  test("is silent without a memo folder and while a broken config runs on defaults", () => {
    for (const toml of [
      category("1_work", "work", "model"),
      category("3_decision", "decision", "human"), // invalid: no model category → defaults in effect
      "[[category]\nbroken", // unparseable: the file is skipped → defaults in effect
    ]) {
      const { root, session } = fixture("ko");
      configure(root, toml);
      expect(memoLines(buildTurnContext(root, "커밋해줘", session)), toml).toEqual([]);
    }
  });

  test("replaces the save hint in its turn", () => {
    const { root, session } = fixture("ko");
    for (let i = 0; i < 7; i++) buildTurnContext(root, i ? `계속 ${i}` : "앞으로 재시도 정책을 쓰자", session);
    const out = buildTurnContext(root, "커밋해줘", session);
    expect(memoLines(out)).toHaveLength(1);
    expect(out).not.toContain("save hint");
  });

  test("keeps its room when wiki excerpts fill the turn", () => {
    const { root, session } = fixture("en");
    const dir = join(root, "docs/wiki/5_topic");
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 3; i++) writeFileSync(join(dir, `router-${i}.md`), `---\ntitle: Zephyr Quartz router ${i}\n---\n## Zephyr Quartz retry\n${Array.from({ length: 9 }, (_, n) => `- Zephyr Quartz retry configuration clause ${i}-${n} keeps the complete exception beside the decision.`).join("\n")}\n`);
    new WikiIndex(root).connect().close();
    const out = buildTurnContext(root, "Change the Zephyr Quartz retry configuration and commit it", session);
    expect(out).toContain("router-");
    expect(memoLines(out)).toHaveLength(1);
    expect(out.length).toBeLessThanOrEqual(1600);
  });
});

describe("a short memo without frontmatter", () => {
  const memo = (lines: number) => ["# 되감기는 10초", "", ...Array.from({ length: lines - 1 }, (_, i) => `- 이유 ${i}`)].join("\n");

  test("is a memo folder's page with no frontmatter and at most 15 non-empty lines", () => {
    const cfg = defaults();
    for (const [rel, content, expected] of [
      ["docs/wiki/3_decision/a.md", memo(15), true],
      ["docs/wiki/4_insight/a.md", memo(2), true],
      ["docs/wiki/3_decision/a.md", memo(16), false],
      ["docs/wiki/2_milestone/a.md", memo(2), false],
      ["docs/wiki/a.md", memo(2), false],
      ["sub/docs/wiki/3_decision/a.md", memo(2), false],
      ["docs/wiki/3_decision/a.md", "\n\n", false],
      ["docs/wiki/3_decision/a.md", `---\n---\n${memo(2)}`, false],
      ["docs/wiki/3_decision/a.md", `---\ntitle: never closed\n${memo(2)}`, false],
      // broken pages, not memos: they were errors before memos existed and stay errors
      ["docs/wiki/3_decision/a.md", `\n---\ntitle: unfinished\n# title\n- test\n`, false],
      ["docs/wiki/3_decision/a.md", `# title\n---\ntitle: unfinished\n- test\n`, false],
      ["docs/wiki/3_decision/a.md", "TODO\n", false],
      ["docs/wiki/3_decision/a.md", "TODO\n- later\n", false],
      ["docs/wiki/3_decision/a.md", "# only a title\n", false],
      ["docs/wiki/3_decision/a.md", "# title\n\n## and a heading\n", false],
      ["docs/wiki/3_decision/a.md", "# title\n<<<<<<< main\n- a\n=======\n- b\n>>>>>>> branch\n", false],
      ["docs/wiki/3_decision/a.md", "# title\n- a\n>>>>>>> branch\n", false],
      ["docs/wiki/3_decision/a.md", "\n# title\r\n\r\n- body\r\n", true],
      ["docs/wiki/3_decision/a.md", "# title\n- body\n\n---\n- after a rule\n", true],
    ] as const) expect(isShortMemo(rel, content, cfg), `${rel} ${content.slice(0, 20)}`).toBe(expected);
  });

  test("lint warns about it and names the command that fills the form; other pages stay errors", () => {
    const { root } = fixture("en");
    for (const [rel, content] of [["3_decision/memo.md", memo(5)], ["3_decision/long.md", memo(20)], ["3_decision/broken.md", "\n---\ntitle: unfinished\n# title\n- test\n"], ["2_milestone/work.md", memo(5)]] as const) {
      mkdirSync(dirname(join(root, "docs/wiki", rel)), { recursive: true });
      writeFileSync(join(root, "docs/wiki", rel), content);
    }
    const index = new WikiIndex(root);
    const conn = index.connect();
    try {
      index.indexAll(conn);
      const [issues] = new Linter(index as unknown as WikiIndexLike, conn).run();
      const found = issues.filter((i) => i.code === "missing-frontmatter");
      const of = (name: string) => found.find((i) => i.path.endsWith(name));
      expect(of("/memo.md")?.severity).toBe("warn");
      expect(of("/memo.md")?.message).toContain("llmwiki okf <repo> --commit");
      expect(of("/long.md")?.severity).toBe("error");
      expect(of("/broken.md")?.severity).toBe("error");
      expect(of("/work.md")?.severity).toBe("error");
    } finally { conn.close(); }
  });
});
