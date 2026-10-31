import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitWikiClean, planWikiClean } from "../src/engine/wiki-clean.ts";
import { git, makeGitRepo } from "./support/git-repo.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

test("clean tracked wiki protects conflicts and pages linked by protected or hot pages", () => {
  const root = mkdtempSync(join(tmpdir(), "wiki-clean-protection-")); roots.push(root);
  makeGitRepo(root);
  const wiki = join(root, "docs/wiki");
  for (const dir of ["3_decision", "4_insight"]) mkdirSync(join(wiki, dir), { recursive: true });
  const page = (title: string, body: string, tier = "") => `---\ntitle: ${title}\ndescription: Fixture\ndate: 2025-01-01\ntags: [test, fixture]\nstatus: stable\n${tier}---\n\n${body}\n`;
  const write = (path: string, text: string) => writeFileSync(join(wiki, path), text);
  write("4_insight/conflict.md", page("Conflict", "> [conflict] unresolved"));
  write("4_insight/linked.md", page("Linked", "linked content"));
  write("4_insight/hot-linked.md", page("Hot linked", "hot linked content"));
  write("4_insight/free.md", page("Free", "free content"));
  write("4_insight/index.md", "# Generated listing\n\n[Free](free.md)\n");
  write("3_decision/protected.md", page("Decision", "[Linked](../4_insight/linked.md)"));
  write("4_insight/hot.md", page("Hot", "[[hot-linked]]", "tier: hot\n"));
  git(root, ["add", "docs/wiki"]);
  git(root, ["commit", "-qm", "fixture"]);
  const plan = planWikiClean(root, { today: "2026-07-23" });
  const reasons = (path: string) => plan.protected.find((p) => p.path.endsWith(`/${path}`))?.reasons;
  expect(reasons("conflict.md")).toContain("unresolved-conflict");
  expect(reasons("linked.md")).toContain("linked-from-protected-or-hot");
  expect(reasons("hot-linked.md")).toContain("linked-from-protected-or-hot");
  expect(plan.automatic.find((p) => p.path.endsWith("free.md"))?.action).toBe("cold");
  const before = readFileSync(join(wiki, "4_insight/conflict.md"), "utf8");
  commitWikiClean(root, { today: "2026-07-23" });
  expect(readFileSync(join(wiki, "4_insight/conflict.md"), "utf8")).toBe(before);
  expect(readFileSync(join(wiki, "4_insight/free.md"), "utf8")).toContain("tier: cold");
});

test("cleanup refuses an incomplete snapshot rather than treating unknown links as absent", () => {
  const root = mkdtempSync(join(tmpdir(), "wiki-clean-unknown-")); roots.push(root);
  const wiki = join(root, "docs/wiki"); mkdirSync(wiki, { recursive: true });
  symlinkSync(join(root, "missing"), join(wiki, "unknown.md"));
  expect(() => planWikiClean(root)).toThrow("unsafe or incomplete wiki snapshot");
});
