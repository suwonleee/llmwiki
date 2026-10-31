import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeJsonlSource } from "../src/engine/sources/claude.ts";
import { codexSource } from "../src/engine/sources/codex.ts";
import { opencodeSource } from "../src/engine/sources/opencode.ts";

for (const source of [claudeJsonlSource, codexSource, opencodeSource]) {
  test(`${source.kind}: full extraction preserves decisions beyond 700 characters and short conclusions`, () => {
    const dir = mkdtempSync(join(tmpdir(), "llmwiki-full-extract-"));
    try {
      const path = join(dir, "session.jsonl");
      const text = "검토 내용🙂".repeat(1500) + " 최종 결정: 배포는 보류한다.";
      const messages = [{ role: "user", text }, { role: "assistant", text: "배포 보류 완료." }];
      const rows = messages.map(({ role, text }) => source.kind === "opencode"
        ? { role, text }
        : source.kind === "codex"
          ? { type: "response_item", payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } }
          : { type: role, message: { role, content: text } });
      const raw = rows.map(row => JSON.stringify(row)).join("\n") + "\n";
      writeFileSync(path, raw);
      const inc = source.parse(path, 0, { cap: Infinity, minChars: 0 });
      expect(inc.users[0]?.text).toBe(text);
      expect(inc.users[0]?.truncated).toBeUndefined();
      expect(inc.assistants[0]?.text).toBe("배포 보류 완료.");
      expect(inc.newOffset).toBe(Buffer.byteLength(raw));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
