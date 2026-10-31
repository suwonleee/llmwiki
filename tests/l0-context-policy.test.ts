import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildContext } from "../src/engine/context.ts";
import { enrollRepo, makeGitRepo } from "./support/git-repo.ts";
import { projectL0Rules } from "../src/engine/l0-context.ts";
import { WikiIndex } from "../src/engine/db.ts";
import { rebuildReferenceGraph } from "../src/engine/refs.ts";
import { sourceChangedPages } from "../src/engine/source-freshness.ts";

test("withholds an entire linked rule with its nested exception while preserving neighboring rules", () => {
  const body = "## Active rules (human-confirmed)\n\n- Old rule [decision](3_decision/old.md)\n  - Except for emergency.\n- Current rule [decision](3_decision/new.md)\n- Local rule without link\n\n## Next\n- Carry on\n";
  const out = projectL0Rules(body, [
    { rel: "3_decision/old.md", retired: true },
    { rel: "3_decision/new.md" },
  ]);
  expect(out).not.toContain("Old rule");
  expect(out).not.toContain("Except for emergency");
  expect(out).toContain("3_decision/old.md");
  expect(out).toContain("retired");
  expect(out).toContain("Current rule [decision](3_decision/new.md)");
  expect(out).toContain("Local rule without link");
  expect(out).toContain("## Next\n- Carry on");
});

test("cold start projects a retired source without modifying L0", () => {
  const tmp = mkdtempSync(join(tmpdir(), "llmwiki-l0-policy-"));
  try {
    const root = enrollRepo(makeGitRepo(join(tmp, "repo")));
    mkdirSync(join(root, "docs/wiki/3_decision"), { recursive: true });
    writeFileSync(join(root, "docs/wiki/3_decision/old.md"), "---\ntitle: Old\nstatus: deprecated\n---\nOld source\n");
    const path = join(root, "docs/wiki/current-state.md");
    const original = "## Now\n- Current work\n\n## Active rules\n- RETIRED RULE [old](3_decision/old.md)\n  - exception to rule\n\n## Next\n- Next task\n";
    writeFileSync(path, original);
    const context = buildContext(root);
    expect(context).not.toContain("RETIRED RULE");
    expect(context).not.toContain("exception to rule");
    expect(context).toContain("3_decision/old.md (retired)");
    expect(context).toContain("Next task");
    expect(readFileSync(path, "utf8")).toBe(original);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test("all flagged states and missing links become pointers, never copied rules", () => {
  const flags = ["cold", "stale", "sourceChanged", "reportedWrong"] as const;
  for (const flag of flags) {
    const out = projectL0Rules("## 유효 규칙\n- SECRET [source](3_decision/a.md)\n", [{ rel: "3_decision/a.md", [flag]: true }]);
    expect(out).not.toContain("SECRET");
    expect(out).toContain("3_decision/a.md");
  }
  const out = projectL0Rules("## Active rules\n- SECRET [missing](3_decision/missing.md)\n", []);
  expect(out).not.toContain("SECRET");
  expect(out).toContain("3_decision/missing.md");
  expect(out).toContain("unresolved");
});

test("code examples are unchanged and numbered rule headings are recognized", () => {
  const body = "```md\n## Active rules\n- EXAMPLE [missing](missing.md)\n```\n\n## 2. Active rules\n- OLD [bad](bad.md)\n";
  const out = projectL0Rules(body, [{ rel: "bad.md", retired: true }]);
  expect(out).toContain("```md\n## Active rules\n- EXAMPLE [missing](missing.md)\n```");
  expect(out).not.toContain("- OLD");
  expect(out).toContain("bad.md (retired)");
});

test("a code file reference is not mistaken for a missing wiki page", () => {
  const body = "## Active rules\n\n- Preserve retries [implementation](../../src/foo.ts)\n  - Except during shutdown.\n\n## Next\n- Continue\n";
  expect(projectL0Rules(body, [])).toBe(body);
});

test("changed indexed sources warn on L0 while preserving Now and Next; overview fallback projects rules", () => {
  const tmp = mkdtempSync(join(tmpdir(), "llmwiki-l0-source-"));
  try {
    const root = enrollRepo(makeGitRepo(join(tmp, "repo")));
    mkdirSync(join(root, "docs/wiki/3_decision"), { recursive: true });
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/policy.ts"), "export const policy = 1;\n");
    writeFileSync(join(root, "docs/wiki/3_decision/rule.md"), "---\ntitle: Rule\nsources:\n  - id: policy\n    resource: src/policy.ts\n---\nA rule.[^policy]\n\n[^policy]: implementation\n");
    const body = "---\nsources:\n  - id: policy\n    resource: src/policy.ts\n---\n## Now\n- CURRENT WORK[^policy]\n\n## Active rules\n- OLD RULE [rule](3_decision/rule.md)\n\n## Next\n- NEXT WORK\n\n[^policy]: implementation\n";
    const current = join(root, "docs/wiki/current-state.md");
    writeFileSync(current, body);
    const index = new WikiIndex(root); index.indexAll(); rebuildReferenceGraph(index);
    writeFileSync(join(root, "src/policy.ts"), "export const policy = 2;\n"); index.indexAll();
    expect(sourceChangedPages(root).has("docs/wiki/3_decision/rule.md")).toBe(true);
    expect(sourceChangedPages(root).has("docs/wiki/current-state.md")).toBe(true);
    let out = buildContext(root);
    expect(out).toContain("CURRENT WORK");
    expect(out).toContain("NEXT WORK");
    expect(out).not.toContain("OLD RULE");
    expect(out).toContain("source changed");
    expect(out).toContain("L0 source changed");
    rmSync(current);
    writeFileSync(join(root, "docs/wiki/overview.md"), body);
    out = buildContext(root);
    expect(out).toContain("CURRENT WORK");
    expect(out).not.toContain("OLD RULE");
    expect(out).toContain("source changed");
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
