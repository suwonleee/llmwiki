import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./support/git-repo.ts";
import { loadEditRules } from "../src/engine/edit-rules.ts";

const roots: string[] = [];
afterEach(() => {
  setSystemTime();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(fields: string): { root: string; path: string; original: string } {
  const root = tempDir("llmwiki-rule-currency-"); roots.push(root);
  const path = join(root, "docs/wiki/3_decision/rule.md");
  mkdirSync(join(root, "docs/wiki/3_decision"), { recursive: true });
  const original = `---\ntitle: Saved policy\n${fields}\nx-llmwiki:\n  applies_to: ["src/**"]\n  rule: "Preserve REQUEST_ID on every retry"\n---\n\nRecorded policy and its historical rationale.\n`;
  writeFileSync(path, original);
  return { root, path, original };
}

test("an explicit expiry is checked again on a cached edit rule without rewriting the decision", async () => {
  setSystemTime(new Date("2029-01-01T00:00:00Z"));
  const { root, path, original } = fixture("stale_after: 2030-01-01T00:00:00Z");
  expect(await loadEditRules(root)).toHaveLength(1);
  setSystemTime(new Date("2030-01-01T00:00:00Z"));
  expect(await loadEditRules(root)).toEqual([]);
  expect(readFileSync(path, "utf8")).toBe(original);
});

test("cold decisions stay available on disk but do not become automatic edit instructions", async () => {
  const { root, path, original } = fixture("tier: cold");
  expect(await loadEditRules(root)).toEqual([]);
  expect(readFileSync(path, "utf8")).toBe(original);
});

test("a missing or invalid expiry is not invented by the consumer", async () => {
  for (const fields of ["", "stale_after: 2020-01-01"]) {
    const { root } = fixture(fields);
    expect(await loadEditRules(root)).toHaveLength(1);
  }
});
