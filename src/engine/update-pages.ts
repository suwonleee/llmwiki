// Machine-local, screened snapshots for whole-turn interactive transcript reading.
// The snapshot is fixed until filed: appended source bytes belong to the next increment.
import { Database } from "bun:sqlite";
import { getDbPath } from "./capture.ts";
import { render, type Increment } from "./extract.ts";

export const UPDATE_PAGE_TURNS = 20;
export interface PageSnapshot {
  rendered: string;
  pageBodies: string[];
  newOffset: number;
}
export interface PageInfo {
  page: number;
  pages: number;
  complete: boolean;
}

/** Keep each retained utterance whole, regardless of its character length. */
export function renderUpdatePages(inc: Increment): string[] {
  const turns = [...inc.users, ...inc.assistants];
  const pages: string[] = [];
  for (let start = 0; start < turns.length; start += UPDATE_PAGE_TURNS) {
    const group = turns.slice(start, start + UPDATE_PAGE_TURNS);
    pages.push(render({ ...inc,
      users: group.filter(turn => turn.role === "user"),
      assistants: group.filter(turn => turn.role === "assistant"),
    }));
  }
  return pages.length ? pages : [render(inc)];
}

function open(): Database {
  const db = new Database(getDbPath());
  db.exec("PRAGMA busy_timeout=5000");
  db.exec(`CREATE TABLE IF NOT EXISTS update_read_snapshot (
    transcript_path TEXT PRIMARY KEY,
    start_offset INTEGER NOT NULL,
    payload TEXT NOT NULL,
    served INTEGER NOT NULL DEFAULT 0
  )`);
  // Keep cached bodies under the same lifetime as their queue receipt, including
  // daemon retention, alias relocation and direct mark paths outside update-done.
  db.exec(`CREATE TRIGGER IF NOT EXISTS update_snapshot_delete
    AFTER DELETE ON capture_queue BEGIN
      DELETE FROM update_read_snapshot WHERE transcript_path=OLD.transcript_path;
    END;
    CREATE TRIGGER IF NOT EXISTS update_snapshot_change
    AFTER UPDATE OF transcript_path, status ON capture_queue
    WHEN NEW.transcript_path != OLD.transcript_path
      OR NEW.status IN ('distilled', 'skipped', 'lost')
    BEGIN
      DELETE FROM update_read_snapshot
        WHERE transcript_path=OLD.transcript_path OR transcript_path=NEW.transcript_path;
    END;
    CREATE TRIGGER IF NOT EXISTS update_snapshot_watermark
    AFTER UPDATE OF byte_offset ON capture_queue BEGIN
      DELETE FROM update_read_snapshot WHERE transcript_path=OLD.transcript_path;
    END;`);
  return db;
}

export function readUpdatePage<T extends PageSnapshot>(
  path: string, offset: number, page: number, create: () => T,
): T & PageInfo {
  if (!Number.isSafeInteger(page) || page < 1) throw new Error("--page must be a positive integer");
  const db = open();
  try {
    return db.transaction(() => {
      const row = db.query("SELECT start_offset, payload, served FROM update_read_snapshot WHERE transcript_path=?")
        .get(path) as { start_offset: number; payload: string; served: number } | null;
      let snapshot: T;
      let served = 0;
      if (row && row.start_offset === offset && Array.isArray(JSON.parse(row.payload).pageBodies)) {
        snapshot = JSON.parse(row.payload) as T;
        served = row.served;
      } else {
        if (page !== 1) throw new Error("No current snapshot; start with --page 1");
        snapshot = create();
        // Revoke legacy EOF issuance before exposing only the first page.
        db.run("DELETE FROM issued_offset WHERE transcript_path=?", [path]);
        db.run("INSERT OR REPLACE INTO update_read_snapshot VALUES (?, ?, ?, 0)", [path, offset, JSON.stringify(snapshot)]);
      }
      const pages = snapshot.pageBodies;
      if (page > pages.length || page > served + 1) {
        throw new Error(`Page ${page} cannot be read yet; read --page ${Math.min(served + 1, pages.length)} next`);
      }
      const newServed = Math.max(served, page);
      db.run("UPDATE update_read_snapshot SET served=? WHERE transcript_path=?", [newServed, path]);
      const complete = newServed === pages.length;
      if (complete) {
        db.run("INSERT INTO issued_offset (transcript_path, new_offset) VALUES (?, ?) ON CONFLICT(transcript_path) DO UPDATE SET new_offset=excluded.new_offset, issued_at=datetime('now')", [path, snapshot.newOffset]);
      }
      return { ...snapshot, rendered: pages[page - 1]!, page, pages: pages.length, complete };
    }).immediate();
  } finally {
    db.close();
  }
}

export function clearUpdatePages(path: string): void {
  const db = open();
  try { db.run("DELETE FROM update_read_snapshot WHERE transcript_path=?", [path]); }
  finally { db.close(); }
}
