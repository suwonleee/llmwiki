import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

function read(relative: string): string {
  return readFileSync(join(ROOT, relative), "utf8");
}

function guidePath(readme: string): string {
  return readme === "README.md" ? "readmes/GUIDE.md" : readme.replace("README.", "GUIDE.");
}

// The short entry point links to the detailed, localized contract; check both surfaces.
function readPublicDocs(path: string): string {
  const content = read(path);
  return /(?:^|\/)README(?:\.[a-z]+)?\.md$/.test(path)
    ? `${content}\n${read(guidePath(path))}` : content;
}

describe("public onboarding documentation", () => {
  test("keeps the agent setup contract exact and executable", () => {
    const contract = read("setup_text.md");
    expect(contract).toContain("reference/INSTALLATION_FLOW.md");
    expect(contract).toContain("./setup.sh --dry-run --harness claude");
    expect(contract).toContain("./setup.sh --harness claude");
    expect(contract).toContain("./setup.sh --harness codex");
    expect(contract).toContain("./setup.sh --harness opencode");
    expect(contract).toContain("`llmwiki doctor --harness codex`");
    expect(contract).toContain("`llmwiki doctor --harness opencode`");
    expect(contract).toContain("`llmwiki config <project-path>`");
    expect(contract).toContain("`llmwiki verify <absolute-project-path> --harness <harness>`");
    expect(contract).toContain("Open `/hooks`");
    expect(contract).toContain("`llmwiki wiki-doctor <project-path>`");
    expect(contract).toContain("$wiki-doctor");
    expect(contract).toContain("`$CODEX_HOME/config.toml`");
    expect(contract).toContain("`developer_instructions`");
    expect(contract).toContain("another orchestrator's state");
  });

  test("keeps the README human-first and moves conditional installation detail to the agent flow", () => {
    const readme = read("README.md");
    const flow = read("reference/INSTALLATION_FLOW.md");

    expect(readme).toContain("Read setup_text.md and install llmwiki");
    expect(readme).toContain("reference/INSTALLATION_FLOW.md");
    expect(readme).toContain("stay in the same setup session");
    expect(flow).toContain("Read the shared flow plus the active harness section only");
    expect(flow).toContain("Every harness install includes the same user-level `llmwiki` launcher");
    expect(flow).toContain("`llmwiki doctor --harness codex`");
    expect(flow).toContain("`llmwiki doctor --harness opencode`");
    expect(flow).toContain("Inspect and trust both current llmwiki hook hashes");
    expect(flow).toContain("llmwiki does not edit `$CODEX_HOME/config.toml` beyond that one tagged sandbox entry");
    expect(flow).toContain("another orchestrator's runtime or preflight state");
    expect(flow).toContain("Restart OpenCode after initial setup or clone re-pointing");
    expect(flow).toContain("Do not migrate automatically");
  });

  test("keeps every README linked to the setup contract and current attribution rule", () => {
    const readmes = [
      ["README.md", "authorship is derived from git history"],
      ["readmes/README.ko.md", "작성자 정보는"],
      ["readmes/README.ja.md", "著者情報は"],
      ["readmes/README.zh.md", "作者信息"],
    ] as const;
    for (const [path, attributionRule] of readmes) {
      const content = readPublicDocs(path);
      expect(read(path)).toContain(guidePath(path).split("/").pop()!);
      expect(read(path)).toContain("OKF v0.2");
      expect(content).toContain("setup_text.md");
      expect(content).toContain("INSTALLATION_FLOW.md");
      expect(content).toContain("support-contract.json");
      expect(content).toContain("wiki-doctor");
      expect(content).toContain(attributionRule);
      expect(content).not.toContain("unattended writes stamp `author:`");
      expect(content).not.toContain("무인 작성 페이지에 `author:`");
      expect(content).not.toContain("無人作成ページに `author:`");
      expect(content).not.toContain("无人值守写入的页面自动盖上 `author:`");
    }
  });

  test("every language documents enrollment, unified uninstall, and opt-in generation", () => {
    for (const path of [
      "README.md",
      "readmes/README.ko.md",
      "readmes/README.ja.md",
      "readmes/README.zh.md",
    ]) {
      const content = readPublicDocs(path);
      expect(content).toContain("llmwiki init");
      expect(content).toContain("llmwiki --help");
      expect(content).toContain("llmwiki <command> --help");
      expect(content).toContain("llmwiki --version");
      expect(content).toContain("./setup.sh --uninstall");
      expect(content).toContain("LLMWIKI_LLM_CMD");
      expect(content).toContain("LLMWIKI_STATE_DIR");
      expect(content).toContain("https://github.com/suwonleee/llmwiki/releases");
      expect(content).not.toContain("git checkout <");
    }
  });

  test("every README tells an updater that a pull alone leaves the installed surfaces behind", () => {
    // The three drift modes this documents were all hit on the author's own machine in one day:
    // the daemon kept sweeping pre-pull code, the OpenCode plugin copy stayed old, and doctor said
    // so while the README had no update procedure at all to send anyone to.
    for (const path of ["README.md", "readmes/README.ko.md", "readmes/README.ja.md", "readmes/README.zh.md"]) {
      const content = readPublicDocs(path);
      expect(content, path).toContain("git pull && ./setup.sh");
      // The reason, not just the command — a bare command is the thing people skip.
      expect(content, path).toContain("[daemon] ⚠️ running code older than this clone");
      expect(content, path).toContain("[opencode] ⚠️ plugin stale");
    }
  });

  test("every README names the one activation step only OpenCode needs", () => {
    // OpenCode loads the plugin at process start, so a session open during setup runs without it.
    // setup.sh's closing notes and the support contract both say so; the READMEs did not.
    for (const [path, phrase] of [
      ["README.md", "restart it once after setup"],
      ["readmes/README.ko.md", "설치 후 한 번 재시작"],
      ["readmes/README.ja.md", "セットアップ後に一度再起動"],
      ["readmes/README.zh.md", "安装后重启一次"],
    ] as const) {
      expect(read(path), path).toContain(phrase);
    }
  });

  test("keeps retired command names out of current user-facing surfaces", () => {
    const surfaces = [
      "README.md",
      "readmes/README.ko.md",
      "readmes/README.ja.md",
      "readmes/README.zh.md",
      "reference/INSTALLATION_FLOW.md",
      "setup_text.md",
      "skill/wiki-save.md",
      "skill/wiki-deep.md",
    ];
    for (const path of surfaces) expect(readPublicDocs(path)).not.toContain("wiki-fast");
  });
});

// A parity test per documented gap (the convention this file already follows): the daemon-drift
// bullet now names the command that fixes it AND the fact that a normal close-out already ran it.
// The English text drifting ahead of the translations is the failure mode these sections are most
// exposed to, so every language is asserted, not just the source one.
test("every README says daemon-sync heals the stale-daemon drift and that the close-out runs it", () => {
  for (const path of [
    "README.md",
    "readmes/README.ko.md",
    "readmes/README.ja.md",
    "readmes/README.zh.md",
  ]) {
    const content = readPublicDocs(path);
    expect(content, `${path} must name the command`).toContain("llmwiki daemon-sync");
    // …and must not leave `doctor --fix` as the only route, which is what sent people to a full
    // health run for a one-line fix.
    expect(content, `${path} must point at the close-out`).toContain("/wiki-save");
    expect(content, `${path} guide must list the command in the dispatcher registry`).toContain(
      "db-health·daemon-sync·wiki-clean",
    );
  }
});

// The daily-use table. It is the only place the README makes a claim from the author's own
// operation rather than from the design, so it carries the two things such a claim can lose:
// the scope that keeps it honest (one developer, one machine, a date) and the commands a reader
// runs to check it. A parity test per gap, in every language.
test("every README's daily-use table keeps its scope caveat and its verification commands", () => {
  for (const path of [
    "README.md",
    "readmes/README.ko.md",
    "readmes/README.ja.md",
    "readmes/README.zh.md",
  ]) {
    const content = readPublicDocs(path);
    // measured, dated, and bounded to one machine — never a projection
    expect(content, `${path} must date the measurement`).toContain("2026-08-21");
    expect(content, `${path} must state the corpus size`).toContain("997");
    // a reader must be able to reproduce every number on their own wiki
    for (const cmd of ["llmwiki doctor", "llmwiki bench", "llmwiki downstream-read"]) {
      expect(content, `${path} must name ${cmd}`).toContain(cmd);
    }
    // the unflattering row stays: dropping it would turn the table into marketing
    expect(content, `${path} must keep the open-through number`).toContain("2.1%");
  }
});

// The no-engine path. The Korean block was trialled and agreed word for word, so it is pinned whole:
// checking a few clauses let its "edit the existing page" be inverted unnoticed. The English block
// has to carry the same clauses. Whoever pastes a block pays for it every session, hence the ceiling.
const AGREED_KO = `## 프로젝트 지식 (docs/wiki)

이 저장소의 결정, 이유, 실패 사례는 \`docs/wiki/\`에 있다. 사람과 에이전트가 함께 쓴다.

- **작업 전:** 이 프로젝트에 관한 요청이면(질문, 분석, 변경 모두) 그 주제어와 동의어로 위키 제목을 찾고(예: \`ls -d docs/wiki/*/* | grep -iE '결제|payment'\`) 주제에 맞는 페이지 1~3개만 읽는다. 말투가 아니라 다루는 대상이 주제어다. 위키 전체를 본문 검색하지 않는다. 요청이 과거 결정이나 사고와 어긋나면 그 내용과 이유, 지금도 유효한지를 답의 첫 부분에 알린다.
- **커밋할 때(요청받지 않은 커밋도):** 이번 작업에서 새로 정한 규칙, 이유가 있는 선택, 다시 겪으면 안 되는 실패가 있을 때 \`docs/wiki/3_decision/\` 또는 \`docs/wiki/4_insight/\`에 10줄 이내로 적어 같은 커밋에 넣는다. 파일 이름에 결론을 쓴다. 같은 주제의 페이지가 있으면 새로 만들지 말고 그 페이지를 고치고, 뒤집힌 결정은 이전 내용과 바꾼 이유를 한 줄로 남긴다. 특정 파일만 커밋하라고 했거나 남길 것이 없으면 쓰지 않는다.
- 저장하려고 대화나 파일을 다시 읽지 않는다. 지금 알고 있는 내용만 적는다. Git이 무시하는 파일은 강제로 추가하지 않는다.
`;
describe("the paste-in guide for repositories without the engine", () => {
  const blocks = () => [...read("readmes/AGENT-GUIDE.md").matchAll(/^```markdown\n(## [\s\S]*?)^```$/gm)].map((m) => m[1]!);

  test("ships one English and one Korean block of at most 1,400 bytes each", () => {
    const [en, ko, ...rest] = blocks();
    expect(rest).toEqual([]);
    for (const block of [ko, en]) expect(Buffer.byteLength(block ?? "")).toBeLessThanOrEqual(1_400);
    expect(ko).toBe(AGREED_KO);
    for (const clause of ["## Project knowledge (docs/wiki)", "at the start of your answer", "When you commit, asked to or not", "10 lines or fewer", "same commit", "edit that page instead of adding a new one", "overturned", "commit only certain files, or nothing is worth keeping, write nothing", "Do not reread the conversation or files"])
      expect(en).toContain(clause);
    for (const block of [ko, en])
      for (const folder of ["docs/wiki/3_decision", "docs/wiki/4_insight"]) expect(block).toContain(folder);
  });

  test("says where each agent reads it and that no engine is needed", () => {
    const guide = read("readmes/AGENT-GUIDE.md");
    expect(guide).toContain("AGENTS.md");
    expect(guide).toContain("CLAUDE.md");
    expect(guide).toMatch(/^@AGENTS\.md$/m);
    expect(guide).toContain("without the llmwiki engine");
    expect(guide).toContain("엔진 없이");
  });

  test("is linked from the English and Korean READMEs", () => {
    expect(read("README.md")).toContain("(readmes/AGENT-GUIDE.md)");
    expect(read("readmes/README.ko.md")).toContain("(AGENT-GUIDE.md#한국어)");
  });
});

// One policy, stated in every public document in its own language: wiki knowledge changes only in a
// commit or on a save request, and any commit may bring a memo of 10 lines or fewer that shows in the diff.
test("the public docs state the commit-memo authorization, not save-only", () => {
  for (const [path, stale, policy] of [
    ["README.md", /only when you ask for a commit/, /only in a commit or when you ask for a save.*whether you asked for it or not.*10 lines or fewer.*diff/],
    ["readmes/GUIDE.md", /only when you ask for a commit/, /only in a commit or when you ask for a save.*whether you asked for it or not.*10 lines or fewer.*diff/],
    ["PRIVACY.md", /only when you ask for a commit/, /only in a commit or when you ask for a save.*whether you asked for it or not.*10 lines or fewer.*diff/],
    ["readmes/README.ko.md", /커밋이나 저장을 요청했을 때만/, /커밋할 때나 저장을 요청했을 때만.*요청 여부와 관계없이 10줄 이내.*diff/],
    ["readmes/GUIDE.ko.md", /커밋이나 저장을 요청했을 때만/, /커밋할 때나 저장을 요청했을 때만.*요청 여부와 관계없이 10줄 이내.*diff/],
    ["readmes/README.ja.md", /コミットか保存を依頼したときだけ/, /コミットするときか、保存を依頼したときだけ.*依頼の有無にかかわらず10行以内.*diff/],
    ["readmes/GUIDE.ja.md", /コミットか保存を依頼したときだけ/, /コミットするときか、保存を依頼したときだけ.*依頼の有無にかかわらず10行以内.*diff/],
    ["readmes/README.zh.md", /只有在你要求提交或保存时/, /只有在提交时或你要求保存时.*无论是否由你要求.*10 行以内.*diff/],
    ["readmes/GUIDE.zh.md", /只有在你要求提交或保存时/, /只有在提交时或你要求保存时.*无论是否由你要求.*10 行以内.*diff/],
  ] as const) {
    const text = read(path).replace(/\n(?!\n)/g, " "); // PRIVACY.md is hard-wrapped
    expect(text, path).not.toMatch(stale);
    expect(text, path).toMatch(policy);
  }
  expect(read("PLUGIN.md").replace(/\n(?!\n)/g, " ")).toContain("whether you asked for the commit or not");
});
