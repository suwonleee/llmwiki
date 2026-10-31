import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { WikiIndex } from "../src/engine/db.ts";
import { buildTurnContext } from "../src/engine/turncontext.ts";
import { _wikiPageCachePath } from "../src/engine/wiki-page-cache.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) { rmSync(_wikiPageCachePath(root), { force: true }); rmSync(root, { recursive: true, force: true }); } });

test("cold metadata is discoverable without injecting its body or declared rule", () => {
  const root = mkdtempSync(join(tmpdir(), "llmwiki-cold-turn-"));
  roots.push(root);
  const wiki = join(root, "docs/wiki/4_insight");
  mkdirSync(wiki, { recursive: true });
  writeFileSync(join(wiki, "archive.md"), "---\ntitle: Archive retrieval\ndescription: archive discovery metadata\ntier: cold\n---\n\n## archive discovery metadata\narchive discovery metadata COLD_BODY_MARKER.\n");
  writeFileSync(join(wiki, "rule.md"), "---\ntitle: Archive policy\ndescription: archive policy metadata\ntier: cold\nx-llmwiki: { applies_to: [\"src/**\"], rule: \"archive policy COLD_RULE_MARKER\" }\n---\n\narchive policy COLD_RULE_BODY.\n");
  new WikiIndex(root).indexAll();

  // Repeat with a warm parsed-page cache: it must retain the tier information too.
  for (let i = 0; i < 2; i++) {
    const excerpt = buildTurnContext(root, "archive discovery metadata");
    expect(excerpt).toContain("archive.md");
    expect(excerpt).toContain("(cold)");
    expect(excerpt).not.toContain("COLD_BODY_MARKER");
    const rule = buildTurnContext(root, "archive policy metadata");
    expect(rule).toContain("rule.md");
    expect(rule).not.toContain("COLD_RULE_MARKER");
    expect(rule).not.toContain("COLD_RULE_BODY");
  }
});
