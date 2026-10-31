import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { WikiIndex } from "../src/engine/db.ts";
import { buildTurnContext } from "../src/engine/turncontext.ts";
import { _wikiPageCachePath } from "../src/engine/wiki-page-cache.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) { rmSync(_wikiPageCachePath(root), { force: true }); rmSync(root, { recursive: true, force: true }); } });

test("expired rule stays discoverable but is not automatically injected", () => {
  const root = mkdtempSync(join(tmpdir(), "llmwiki-expired-turn-"));
  roots.push(root);
  const wiki = join(root, "docs/wiki/3_decision");
  mkdirSync(wiki, { recursive: true });
  writeFileSync(join(wiki, "expired.md"), '---\ntitle: Retry policy\nstale_after: "2020-01-01T00:00:00Z"\nx-llmwiki: { applies_to: ["src/**"], rule: "Retry policy EXPIRED_MARKER" }\n---\n\nRetry policy content.\n');
  writeFileSync(join(wiki, "current.md"), '---\ntitle: Cache policy\nstale_after: "2099-01-01T00:00:00Z"\nx-llmwiki: { applies_to: ["src/**"], rule: "Cache policy CURRENT_MARKER" }\n---\n\nCache policy content.\n');
  new WikiIndex(root).indexAll();
  const expired = buildTurnContext(root, "retry policy");
  expect(expired).toContain("expired.md");
  expect(expired).toContain("(stale)");
  expect(expired).not.toContain("EXPIRED_MARKER");
  expect(buildTurnContext(root, "cache policy")).toContain("CURRENT_MARKER");
});
