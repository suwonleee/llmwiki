import { afterEach, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as capture from "../src/engine/capture.ts";
import * as update from "../src/engine/update.ts";
import { renderUpdatePages, UPDATE_PAGE_TURNS } from "../src/engine/update-pages.ts";
import { Database } from "bun:sqlite";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function setup(text: string, kind = "claude-jsonl", count = 1) {
  const dir = mkdtempSync(join(tmpdir(), "wiki-pages-")); dirs.push(dir);
  const repo = join(dir, "repo"); mkdirSync(repo);
  capture.setStateDir(join(dir, "state"));
  const path = join(dir, "session.jsonl");
  const message = kind === "codex"
    ? { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } }
    : { type: "user", cwd: repo, message: { content: text } };
  writeFileSync(path, (JSON.stringify(message) + "\n").repeat(count));
  capture.enqueue(path, "pages-test", repo, 1, kind);
  return { repo, path };
}

test("a giant utterance stays whole with no character limit", () => {
  const text = "😀한글".repeat(30000) + "FINAL_DECISION";
  const pages = renderUpdatePages({ users: [{ ts: "", role: "user", text }],
    assistants: [], newOffset: 0, cwd: null, sessionId: null });
  expect(pages).toHaveLength(1);
  expect(pages[0]).toContain(text);
});

for (const kind of ["claude-jsonl", "codex"]) {
  test(`${kind}: all pages required, retries stable, full long text delivered`, () => {
    const body = "한글😀가나다 ".repeat(4000) + "TAIL_AFTER_700";
    const { repo, path } = setup(body, kind, UPDATE_PAGE_TURNS * 2 + 1);
    // Simulate issuance left by the old whole-session implementation.
    capture.recordIssuedOffset(path, statSync(path).size);
    const first = update.nextIncrement(repo, path);
    expect(first.pages).toBeGreaterThan(2);
    expect(first.complete).toBe(false);
    expect(capture.issuedOffset(path)).toBeNull();
    expect(() => update.markUpdated(repo, path, first.newOffset)).toThrow(/no update-next extract/);
    expect(() => update.nextIncrement(repo, path, first.pages)).toThrow(/cannot be read yet/);
    expect(update.nextIncrement(repo, path).rendered).toBe(first.rendered);
    const rendered = [first.rendered];
    for (let page = 2; page <= first.pages; page++) {
      const inc = update.nextIncrement(repo, path, page);
      rendered.push(inc.rendered);
      expect(inc.rendered).toContain(body);
      expect(inc.complete).toBe(page === first.pages);
    }
    expect(rendered.join("")).toContain(body);
    expect(rendered.join("")).not.toContain("TRUNCATED");
    update.markUpdated(repo, path, first.newOffset);
    expect(capture.getOffset(path)).toBe(first.newOffset);
    const db = new Database(capture.getDbPath());
    expect(db.query("SELECT count(*) AS n FROM update_read_snapshot").get()).toEqual({ n: 0 }); db.close();
  });
}

test("snapshot ignores appended data until filed, then next increment exposes it", () => {
  const { repo, path } = setup("x".repeat(25000), "claude-jsonl", UPDATE_PAGE_TURNS + 1);
  const first = update.nextIncrement(repo, path);
  appendFileSync(path, JSON.stringify({ type: "assistant", message: { content: "짧은 결론" } }) + "\n");
  for (let page = 2; page <= first.pages; page++) {
    const inc = update.nextIncrement(repo, path, page);
    expect(inc.newOffset).toBe(first.newOffset);
    expect(inc.rendered).not.toContain("짧은 결론");
  }
  update.markUpdated(repo, path, first.newOffset);
  expect(update.nextIncrement(repo, path).rendered).toContain("짧은 결론");
});

test("snapshot continuation survives source removal without rereading it", () => {
  const { repo, path } = setup("x".repeat(25000), "claude-jsonl", UPDATE_PAGE_TURNS + 1);
  const first = update.nextIncrement(repo, path);
  rmSync(path);
  const second = update.nextIncrement(repo, path, 2);
  expect(second.newOffset).toBe(first.newOffset);
  expect(second.page).toBe(2);
});

test("invalid and out-of-order page requests never issue a completion offset", () => {
  const { repo, path } = setup("x".repeat(25000), "claude-jsonl", UPDATE_PAGE_TURNS + 1);
  for (const page of [0, -1, NaN, Infinity, 1.5, 2]) expect(() => update.nextIncrement(repo, path, page)).toThrow();
  expect(capture.issuedOffset(path)).toBeNull();
});

test("secrets are screened before caching, and skipped close-out removes cached content", () => {
  const credential = `AKIA${"A".repeat(16)}`;
  const { repo, path } = setup("Decision context ".repeat(1500) + credential + " keep the safe conclusion.");
  const first = update.nextIncrement(repo, path);
  const db = new Database(capture.getDbPath());
  const cached = db.query("SELECT payload FROM update_read_snapshot").get() as { payload: string };
  expect(cached.payload).not.toContain(credential);
  update.markUpdated(repo, path, first.newOffset, true);
  expect(db.query("SELECT count(*) AS n FROM update_read_snapshot").get()).toEqual({ n: 0 });
  db.close();
});

test("CLI exposes safe continuation and withholds the completion offset on partial reads", () => {
  const { repo, path } = setup("context ".repeat(4000), "claude-jsonl", UPDATE_PAGE_TURNS * 2 + 1);
  const run = (page: string) => Bun.spawnSync([process.execPath, "src/cli.ts", "update-next", repo, path, "--page", page], {
    cwd: import.meta.dir + "/..", env: process.env,
  });
  const first = run("1");
  expect(first.exitCode).toBe(0);
  const output = first.stdout.toString();
  expect(output).toContain("new_offset=withheld");
  expect(output).toContain("end_offset=");
  expect(output).toContain("--page 2");
  expect(output).toContain("context ".repeat(4000).trim());
  expect(output.length).toBeGreaterThan(10000);
  const invalid = run("3");
  expect(invalid.exitCode).not.toBe(0);
  expect(capture.issuedOffset(path)).toBeNull();
});

test("retention tombstones erase cached transcript material", () => {
  const { repo, path } = setup("private retained text ".repeat(1000));
  update.nextIncrement(repo, path);
  rmSync(path);
  const db = new Database(capture.getDbPath());
  db.run("UPDATE capture_queue SET first_seen='2000-01-01 00:00:00' WHERE transcript_path=?", [path]);
  capture.prune();
  expect(db.query("SELECT count(*) AS n FROM update_read_snapshot").get()).toEqual({ n: 0 });
  db.close();
});

test("queue row deletion and path relocation erase cached transcript material", () => {
  for (const mutation of ["DELETE FROM capture_queue WHERE transcript_path=?", "UPDATE capture_queue SET transcript_path=transcript_path || '.moved' WHERE transcript_path=?", "UPDATE capture_queue SET byte_offset=0, status='pending' WHERE transcript_path=?"]) {
    const { repo, path } = setup("private retained text ".repeat(1000));
    update.nextIncrement(repo, path);
    const db = new Database(capture.getDbPath());
    db.run(mutation, [path]);
    expect(db.query("SELECT count(*) AS n FROM update_read_snapshot").get()).toEqual({ n: 0 });
    db.close();
  }
});

test("old character-split snapshots restart safely without inheriting completion", () => {
  const { repo, path } = setup("retained decision", "claude-jsonl", UPDATE_PAGE_TURNS + 1);
  const first = update.nextIncrement(repo, path);
  const db = new Database(capture.getDbPath());
  const row = db.query("SELECT payload FROM update_read_snapshot").get() as { payload: string };
  const legacy = JSON.parse(row.payload);
  delete legacy.pageBodies;
  db.run("UPDATE update_read_snapshot SET payload=?, served=99", [JSON.stringify(legacy)]);
  capture.recordIssuedOffset(path, first.newOffset);
  expect(() => update.nextIncrement(repo, path, 2)).toThrow(/start with --page 1/);
  const restarted = update.nextIncrement(repo, path, 1);
  expect(restarted.complete).toBe(false);
  expect(capture.issuedOffset(path)).toBeNull();
  db.close();
});
