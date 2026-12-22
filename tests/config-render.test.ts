// Canonical-default contract: stock prompt/rules text is pinned so intentional format changes
// reach every writer together. Custom configs take the generic branch (also pinned).
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaults, isStockConventions, renderDomainBullets, renderDomainList,
  renderBodyStyleRule, renderMarkdownStyleRule, renderGroundingRule, renderTerminologyLine, renderRuleCategories, renderRuleHumanQueue,
  commitMemoTargets, domainToDir, getConfig, renderRuleAuthoringBrief, renderRuleTitleScan, _resetForTests, type CategoryDef,
} from "../src/engine/config.ts";
import { schemaText, writePromptTemplate } from "../src/engine/autoupdate.ts";

test("stock conventions are detected", () => {
  expect(isStockConventions(defaults())).toBe(true);
});

test("schemaText renders the canonical stock prompt", () => {
  expect(schemaText(defaults())).toBe(`Wiki page rules (strict):
- Begin the file with a YAML frontmatter block (Open Knowledge Format) containing: type, title, description (one sentence), date (YYYY-MM-DD), tags ([2+ entries]), status (stable|draft), sources.
- Choose ONE type for this page and set the \`type:\` field to it:
  - Direction — the project's big direction/strategy, OR a shift in it this session (from what → to what, and why). Rare.
  - Milestone — work progress + what's next: what was built / changed / measured this session, plus any remaining TODOs the human stated.
  - Decision — an ADR: a problem the HUMAN faced this (or a past) session, the alternatives weighed, and the choice made (context / decision / alternatives / consequences).
  - Insight — a realization or lesson surfaced while working with the human (a gotcha, a non-obvious learning, what made the result better) that helps future work.
- Every factual claim must carry a footnote citation \`[^s1]\`, and the file must end with \`[^s1]: <TRANSCRIPT_FILENAME>\`. Each footnote label has a matching \`sources:\` entry: \`- { id: s1, resource: <TRANSCRIPT_FILENAME> }\`.
- Link other wiki pages with relative markdown links (\`[Title](../5_topic/page.md)\`), never \`[[wikilinks]]\`. Do not write \`domain:\`, \`source:\`, \`updated:\`, \`generated:\` or \`verified:\` — the engine stamps provenance.
- Grounding rule: write only what is grounded in the transcript. For Milestone, record stated facts. For Insight / Decision / Direction, summarize what the HUMAN actually realized or decided — never invent judgments, opinions, or decisions the human did not make. When unsure, omit.
- Usefulness rule: everything written must help the NEXT work session. No filler, no restating the obvious.
- Body style: numbered sections holding a bullet hierarchy a person can scan.
    - Sections \`## 1. <label>\`, \`## 2. <label>\` … in reading order; split one as \`### 1-1. <label>\` only when it has parts. Sections start once a page holds 6+ top-level bullets; a shorter one stays a bare list under the TL;DR.
    - Inside a section: one concrete claim, decision, result, or action per \`-\`; supporting detail at \`    -\`; deeper detail at \`        -\`. No fourth level.
    - A bullet enumerating more than three items becomes a parent plus one child per item — never a \`·\`-joined line.
    - Endings: noun phrases or telegraphic endings natural to the page language; keep verbs when actor, action, condition, or outcome would be unclear. No abstract framing, no child repeating its parent.
- Markdown mechanics (advisory, new pages only):
    - Link text names its target — a page title or what the reader gets. Never \`here\`, \`this\`, or a bare URL.
    - Fenced code blocks with the language declared (\`\`\`ts, \`\`\`bash); never indent-only blocks.
    - Tables only for parallel items sharing the same columns. Anything ragged, prose-filled, or under three rows is a list.
- Write the page body in the SAME language as the session transcript / conversation (match the source; do not force or translate to a fixed language). Use English if the source language is unclear.
- Regardless of the prose language, keep code identifiers, file paths, function/API names, CLI commands, config keys, and error strings VERBATIM in their original form (do not translate or transliterate them) — they are the language-invariant search anchors of this wiki.
- Terminology (lint-enforced, advisory): avoid jargon a person wouldn't naturally say — e.g. when writing Korean prefer \`방향성\` (NOT 진북/북극성/north-star) and \`업데이트\`/\`update\` (NOT distill).`);
});

// The rule rides in every WRITE / VERIFY / merge prompt, so its size is a real per-pass cost:
// carry the exact shape (numbers, indents, the enumeration rule) and nothing more.
test("body style contract carries the exact shape and stays cheap enough to repeat", () => {
  const rule = renderBodyStyleRule();
  expect(rule).toContain("`## 1. <label>`");
  expect(rule).toContain("`### 1-1. <label>`");
  expect(rule).toContain("one concrete claim, decision, result, or action");
  expect(rule).toContain("`    -`");
  expect(rule).toContain("`        -`");
  expect(rule).toContain("more than three items");
  expect(rule).toContain("noun phrases or telegraphic endings");
  expect(rule.length).toBeLessThan(900);
});

test("writePromptTemplate asks for the OKF type by name and keeps the terminology line (stock)", () => {
  const wp = writePromptTemplate(defaults());
  expect(wp).toContain("(Direction, Milestone, Decision, or Insight) and set the `type:` frontmatter field.");
  expect(wp).toContain("The footnote `[^s1]:` must contain ONLY the bare filename");
  expect(wp).toContain("- Terminology (lint-enforced, advisory): avoid jargon a person wouldn't say — e.g. when writing Korean prefer `방향성` (not 진북/북극성/north-star) and `업데이트`/`update` (not distill).");
});

test("cold-start rules render byte-identical to the historical text (stock)", () => {
  expect(renderRuleCategories("en")).toBe(
    "2) Record only what helps future work (no noise). Categories (reading order): 1_direction (big direction) / 2_milestone (work done + what's next) / 3_decision (problem·alternatives·choice = ADR) / 4_insight (realizations·gotchas while working).",
  );
  expect(renderRuleHumanQueue("ko")).toBe(
    "   방향성 전환(1_direction)만 사람 판단: 본문을 단정하지 말고 docs/wiki/0_review/ 에 올려 사람이 확정하게 한다. 분류 애매·품질 실패는 0_review로 보내지 말 것(모델이 판단/기각). 사람이 방향성을 처리하면 그 파일은 삭제.",
  );
});

test("custom conventions take the generic branch with the config's own words", () => {
  const c = defaults();
  c.categories = [
    { dir: "1_goal", domain: "goal", review: "human", guide: "분기 목표" },
    { dir: "2_lesson", domain: "lesson", review: "model", guide: "교훈" },
  ];
  expect(isStockConventions(c)).toBe(false);
  expect(renderDomainBullets(c)).toBe("  - Goal — 분기 목표\n  - Lesson — 교훈");
  expect(renderDomainList(c)).toBe("Goal, or Lesson");
  expect(renderGroundingRule(c)).toContain("For Lesson, record stated facts. For Goal,");
  expect(renderRuleCategories("ko", c)).toContain("1_goal (분기 목표) / 2_lesson (교훈)");
  expect(renderRuleHumanQueue("en", c)).toContain("(1_goal)");
  c.bannedTerms = [["foo", "bar"]];
  expect(renderTerminologyLine(c)).toContain("`foo` (prefer `bar`)");
});

const withCategories = (...rows: [string, string, "human" | "model", string[]?][]) => {
  const c = defaults();
  c.categories = rows.map(([dir, domain, review, aliases]): CategoryDef => ({ dir, domain, review, guide: "g", ...(aliases ? { aliases } : {}) }));
  return c;
};

// The commit memo names folders, so it must name the ones THIS config declares — and the ones the
// engine itself files that content into (domainToDir), never a second opinion of its own.
test("commit-memo folders follow the configured decision and lesson categories", () => {
  for (const [cfg, expected] of [
    [defaults(), { decision: "3_decision", lesson: "4_insight" }],
    [withCategories(["1_work", "work", "model"], ["2_adr", "decision", "model"], ["3_lesson", "lesson", "model"]), { decision: "2_adr", lesson: "3_lesson" }],
    // an alias, in any letter case
    [withCategories(["1_work", "work", "model"], ["2_notes", "memo", "model", ["Decision"]]), { decision: "2_notes" }],
    [withCategories(["1_work", "work", "model"], ["2_notes", "memo", "model", ["INSIGHT"]]), { lesson: "2_notes" }],
    [withCategories(["1_work", "work", "model"], ["2_notes", "memo", "model", ["Lesson"]]), { lesson: "2_notes" }],
    // one folder holding both kinds
    [withCategories(["1_notes", "memo", "model", ["decision", "lesson"]]), { decision: "1_notes", lesson: "1_notes" }],
    [withCategories(["1_work", "work", "model"]), {}],
  ] as const) {
    const targets = commitMemoTargets(cfg);
    expect(targets).toEqual(expected);
    if (targets.decision) expect(domainToDir("decision", cfg)).toBe(targets.decision);
  }
});

// A person confirms what lands in a human-gated category. Its content must not slip into whichever
// other folder happens to be writable.
test("content a person must confirm has no commit-memo folder", () => {
  expect(commitMemoTargets(withCategories(["1_vote", "decision", "human"], ["3_learn", "insight", "model"]))).toEqual({ lesson: "3_learn" });
  expect(commitMemoTargets(withCategories(["2_adr", "decision", "model"], ["5_check", "insight", "human"]))).toEqual({ decision: "2_adr" });
  expect(commitMemoTargets(withCategories(["1_vote", "decision", "human"], ["2_notes", "memo", "model", ["decision"]]))).toEqual({});
  expect(commitMemoTargets(withCategories(["1_work", "work", "model"], ["2_check", "insight", "human"], ["3_lesson", "lesson", "model"]))).toEqual({});
  // two categories claiming one name: the gate holds in either order of declaration
  for (const rows of [
    [["1_vote", "decision", "human"], ["2_notes", "memo", "model", ["decision"]]],
    [["1_work", "work", "model"], ["2_notes", "memo", "model", ["insight"]], ["3_check", "insight", "human"]],
    [["1_work", "work", "model"], ["0_review", "memo", "model", ["decision"]], ["2_adr", "decision", "model"]],
  ] as Parameters<typeof withCategories>[]) {
    expect(commitMemoTargets(withCategories(...rows))).toEqual({});
    expect(commitMemoTargets(withCategories(...rows.toReversed()))).toEqual({});
  }
  // … and when every claimant is writable, the category named for it wins, in either order too
  const both: Parameters<typeof withCategories> = [["1_notes", "memo", "model", ["decision"]], ["2_adr", "decision", "model"]];
  expect(commitMemoTargets(withCategories(...both))).toEqual({ decision: "2_adr" });
  expect(commitMemoTargets(withCategories(...both.toReversed()))).toEqual({ decision: "2_adr" });
  // the review queue is where questions wait, not where a memo is filed
  expect(commitMemoTargets(withCategories(["0_review", "decision", "model"], ["4_insight", "insight", "model"]))).toEqual({ lesson: "4_insight" });
});

test("an alias routes in any letter case", () => {
  const c = withCategories(["1_work", "work", "model"], ["2_notes", "memo", "model", ["Decision"]]);
  expect(domainToDir("decision", c)).toBe("2_notes");
  expect(domainToDir("unrelated", c)).toBe("1_work");
});

// Reading is not writing: a category a person confirms is read like any other, and a config that
// failed to load still leaves folders worth scanning.
test("the title scan names every configured decision and lesson folder, human-gated ones included", () => {
  for (const [cfg, ls] of [
    [defaults(), "`ls docs/wiki/3_decision`, `ls docs/wiki/4_insight`"],
    [withCategories(["1_work", "work", "model"], ["2_vote", "decision", "human"], ["3_check", "insight", "human"]), "`ls docs/wiki/2_vote`, `ls docs/wiki/3_check`"],
    [withCategories(["1_work", "work", "model"], ["2_adr", "decision", "model"], ["3_seen", "insight", "human"], ["4_lesson", "lesson", "model"]), "`ls docs/wiki/2_adr`, `ls docs/wiki/3_seen`, `ls docs/wiki/4_lesson`"],
    [withCategories(["1_notes", "memo", "model", ["Decision", "lesson"]]), "`ls docs/wiki/1_notes`"],
    [withCategories(["2_notes", "memo", "model", ["decision"]], ["1_vote", "decision", "human"]), "`ls docs/wiki/2_notes`, `ls docs/wiki/1_vote`"],
    [{ ...defaults(), error: "broken" }, "`ls docs/wiki/3_decision`, `ls docs/wiki/4_insight`"],
    // the name lands in a command the agent runs
    [withCategories(["1_work", "work", "model"], ["my decisions; echo it's", "decision", "model"]), "`ls 'docs/wiki/my decisions; echo it'\\''s'`"],
  ] as const) for (const lang of ["ko", "en"] as const) expect(renderRuleTitleScan(lang, cfg)).toContain(ls);
});

test("without a decision or lesson category there is no title scan", () => {
  for (const lang of ["ko", "en"] as const) expect(renderRuleTitleScan(lang, withCategories(["1_work", "work", "model"]))).toBe("");
});

const SAVE_ONLY = {
  ko: "2) 위키 지식 저작은 사용자가 명시적으로 요청한 경우에만 수행한다: /wiki-save, /wiki-deep 또는 동등한 명시적 저장 요청. 요청 전에는 위키 지식을 만들거나 수정하거나 삭제하지 않는다. 제안만으로는 허가되지 않는다. 카테고리·0_review(사람 판단)·근거·frontmatter 규칙은 해당 스킬 또는 `llmwiki conventions`를 따른다.",
  en: "2) Author wiki knowledge only when the user explicitly requests /wiki-save, /wiki-deep, or an equivalent explicit save. Do not create, edit, or delete wiki knowledge before that request. A suggestion is not authorization. Follow the skill or `llmwiki conventions` for categories, 0_review (human judgment), grounding and frontmatter.",
};

// Nowhere to put a memo → a commit request authorizes nothing, and the earlier rule stands verbatim.
test("without a usable memo folder the save-only rule is unchanged", () => {
  for (const c of [
    withCategories(["1_work", "work", "model"]),
    withCategories(["1_work", "work", "model"], ["2_adr", "decision", "human"]),
  ]) for (const lang of ["ko", "en"] as const) expect(renderRuleAuthoringBrief(lang, c)).toBe(SAVE_ONLY[lang]);
});

// `aliases = ["Decision"]` never matched before letter case was ignored. Ignoring it must not take a
// page from the category it already went to: here, the one a person confirms.
test("an alias in another letter case claims only what no category claimed", () => {
  const cfg = withCategories(["1_adr", "adr", "model", ["Decision"]], ["2_gate", "decision-review", "human"]);
  expect(domainToDir("decision-review", cfg)).toBe("2_gate");
  expect(domainToDir("decision", cfg)).toBe("1_adr");
});

// `[category]` for `[[category]]` leaves the defaults in effect. What the file meant to put behind a
// person is unknown, so no memo; its other settings still count, and the person is told.
test("a category table one bracket short closes the commit memo and says why", () => {
  const clone = mkdtempSync(join(tmpdir(), "llmwiki-single-bracket-"));
  try {
    mkdirSync(join(clone, "configs"));
    writeFileSync(join(clone, "configs", "team.toml"), '[wiki]\nlang = "ko"\n[category]\ndir = "3_decision"\ndomain = "decision"\nreview = "human"\n');
    _resetForTests(clone);
    const cfg = getConfig("/some/repo");
    expect(cfg.lang).toBe("ko");
    expect(cfg.warning).toContain("[[category]]");
    expect(commitMemoTargets(cfg)).toEqual({});
  } finally {
    _resetForTests();
    rmSync(clone, { recursive: true, force: true });
  }
});

// Defaults standing in for a config that failed to load say nothing about what the team allows: the
// folder the defaults name may be the very one the broken file put behind a person.
test("a config that failed to load authorizes no commit memo", () => {
  const clone = mkdtempSync(join(tmpdir(), "llmwiki-broken-config-"));
  try {
    mkdirSync(join(clone, "configs"));
    for (const toml of ['[[category]]\ndir = "3_decision"\ndomain = "decision"\nreview = "human"\nguide = "g"\n', "[[category]\nbroken"]) {
      writeFileSync(join(clone, "configs", "team.toml"), toml);
      _resetForTests(clone);
      const cfg = getConfig("/some/repo");
      expect(cfg.categories.map((c) => c.dir)).toContain("3_decision"); // running on defaults
      expect(commitMemoTargets(cfg)).toEqual({});
      for (const lang of ["ko", "en"] as const) expect(renderRuleAuthoringBrief(lang, cfg)).toBe(SAVE_ONLY[lang]);
    }
  } finally {
    _resetForTests();
    rmSync(clone, { recursive: true, force: true });
  }
});

// The unread file may be the one that governs this repo, so what replaces it proves nothing —
// built-in defaults, another configs/ file or the root file alike.
test("one unreadable config file closes the commit memo whichever config stands in for it", () => {
  const usable = '[[category]]\ndir = "9_default"\ndomain = "decision"\nreview = "model"\nguide = "g"\n';
  for (const standIn of ["configs/default.toml", "configs/other.toml", "llmwiki.config.toml"]) {
    const clone = mkdtempSync(join(tmpdir(), "llmwiki-unread-config-"));
    try {
      mkdirSync(join(clone, "configs"));
      writeFileSync(join(clone, standIn), (standIn.includes("other") ? 'applies_to = ["/some"]\n' : "") + usable);
      _resetForTests(clone);
      expect(commitMemoTargets(getConfig("/some/repo")), standIn).toEqual({ decision: "9_default" });
      // `[broken` would not do: Bun 1.2.21 reads an unterminated table header as an empty table.
      writeFileSync(join(clone, "configs", "team.toml"), 'applies_to = ["/some/repo"]\nbroken =');
      _resetForTests(clone);
      const cfg = getConfig("/some/repo");
      expect(cfg.categories.map((c) => c.dir), standIn).toEqual(["9_default"]);
      expect(commitMemoTargets(cfg), standIn).toEqual({});
    } finally {
      _resetForTests();
      rmSync(clone, { recursive: true, force: true });
    }
  }
});

// Adopted from Google's Markdown style guide (google/styleguide docguide, CC-BY 3.0), paraphrased.
// Advisory by design: it rides the authoring prompts, and no lint rule enforces it — the corpus is
// never swept retroactively. The two rules deliberately NOT adopted are pinned here too, because
// "we considered and rejected these" is the part a future edit is most likely to undo by accident.
test("markdown mechanics rule carries the three adopted rules and neither rejected one", () => {
  const rule = renderMarkdownStyleRule();
  expect(rule).toContain("Link text names its target");
  expect(rule).toContain("Fenced code blocks with the language declared");
  expect(rule).toContain("Tables only for parallel items");
  // rejected: an 80-column wrap (fights Korean prose) and lazy `1.` numbering (collides with the
  // numbered-section convention, where the number is a label a reader cites)
  expect(rule).not.toContain("80");
  expect(rule).not.toMatch(/lazy/i);
});
