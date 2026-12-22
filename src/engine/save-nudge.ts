// A disposable, prompt-only reminder. Never open a transcript or equate enqueue with save.
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync, type Stats } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { canonicalRoot } from "./repo-write.ts";

export type SaveNudgeEvent = "completed" | "declined";
interface NudgeState { turns: number; signal: boolean; last: string; emitted: boolean; terminal?: SaveNudgeEvent; memo?: string; noWiki?: true }
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const MAX_BYTES = 2048;
const MIN_TURNS = 8;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const saveNudgeEnabled = () => (process.env.LLMWIKI_SAVE_NUDGE ?? "").trim().toLowerCase() !== "off";
export const _saveNudgeDir = (repo: string, session: string) => join(tmpdir(), `llmwiki-save-nudge-${digest(`${canonicalRoot(repo)}\n${session}`).slice(0, 24)}`);
const own = (st: Stats) => typeof process.getuid !== "function" || st.uid === process.getuid();

function directory(repo: string, session: string): string | null {
  if (!session.trim() || session.length > 512) return null;
  const path = _saveNudgeDir(repo, session);
  try { mkdirSync(path, { mode: 0o700 }); } catch { /* existing; validate below */ }
  try {
    const st = lstatSync(path);
    return st.isDirectory() && !st.isSymbolicLink() && own(st) && (st.mode & 0o077) === 0 ? path : null;
  } catch { return null; }
}

// Serialize competing hooks and claim emission under the same lock. An interrupted writer
// leaves a lock and silences reminders for that session; duplicate reminders are worse.
function change(repo: string, session: string, apply: (st: NudgeState) => string): { ok: boolean; text: string } {
  const dir = directory(repo, session);
  if (!dir) return { ok: false, text: "" };
  const lock = join(dir, "lock");
  let locked = false;
  let fd: number | null = null;
  try {
    closeSync(openSync(lock, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | NOFOLLOW, 0o600));
    locked = true;
    const path = join(dir, "state.json");
    fd = openSync(path, constants.O_RDWR | constants.O_CREAT | NOFOLLOW, 0o600);
    const stat = fstatSync(fd);
    if (!stat.isFile() || !own(stat) || stat.nlink !== 1 || (stat.mode & 0o077) || stat.size > MAX_BYTES) return { ok: false, text: "" };
    let st: NudgeState = { turns: 0, signal: false, last: "", emitted: false };
    if (stat.size) {
      const parsed = JSON.parse(readFileSync(fd, "utf8"));
      if (!Number.isSafeInteger(parsed.turns) || parsed.turns < 0 || parsed.turns > 1_000_000 || typeof parsed.signal !== "boolean" || typeof parsed.emitted !== "boolean" || typeof parsed.last !== "string" || !/^[a-f0-9]{64}$/.test(parsed.last) || (parsed.terminal !== undefined && !["completed", "declined"].includes(parsed.terminal)) || (parsed.memo !== undefined && !/^[a-f0-9]{64}$/.test(parsed.memo)) || (parsed.noWiki !== undefined && parsed.noWiki !== true)) return { ok: false, text: "" };
      st = parsed;
    }
    const text = apply(st);
    if (!st.last) st.last = digest("");
    // Explicit position: readFileSync has advanced the descriptor to EOF.
    const bytes = Buffer.from(JSON.stringify(st));
    writeSync(fd, bytes, 0, bytes.length, 0);
    ftruncateSync(fd, bytes.length);
    return { ok: true, text };
  } catch { return { ok: false, text: "" }; }
  finally {
    if (fd !== null) closeSync(fd);
    if (locked) { try { unlinkSync(lock); } catch { /* fail quiet */ } }
  }
}

/** Generic synthetic signals, never actual user utterances. Only the incoming prompt is read. */
export function hasSaveSignal(prompt: string): boolean {
  return /앞으로|하지\s*마|이걸로\s*가자|그게\s*아니라|정정|결정|\b(?:from now on|do not|don't|we decided|let['’]s use|correction|instead of)\b|今後|しないで|ではなく|以后|不要|决定/iu.test(prompt);
}

/** A prompt that already runs the save procedure, in any harness's spelling. */
export const SAVE_COMMAND = /^\s*[/$](?:[\w-]+:)?wiki-(?:save|deep)\b/i;

/** Model context only. The caller must deliver the returned hint; no human systemMessage.
 *  `commitMemo` answers whether a decision memo may go into this repository's commits (commit-memo.ts); asked only when the hint is due. */
export function observeSaveNudge(repo: string, prompt: string, session: string, opts: { ko?: boolean; commitMemo?: () => boolean } = {}): string {
  if (!saveNudgeEnabled() || !prompt.trim() || !session.trim() || SAVE_COMMAND.test(prompt)) return "";
  return change(repo, session, st => {
    if (st.terminal || st.emitted) return "";
    const last = digest(prompt);
    if (st.last === last) return ""; // a retried delivery is not another user turn
    st.last = last;
    st.turns = Math.min(st.turns + 1, 1_000_000);
    st.signal ||= hasSaveSignal(prompt);
    if (st.turns < MIN_TURNS || !st.signal) return "";
    st.emitted = true;
    if (opts.commitMemo?.() ?? true) {
      return opts.ko
        ? "[llmwiki save hint — 모델용] 의미 있는 결정이 있었다면: 커밋하는 작업은 그 커밋에 짧은 위키 메모를 넣는 것으로 충분하다. 커밋 없이 끝날 때만 `/wiki-save`를 한 번 제안하라. 사용자가 원하지 않으면 다시 제안하지 마라."
        : "[llmwiki save hint — model only] If this work produced a meaningful decision: when it is being committed, a short wiki memo in that commit is enough; offer `/wiki-save` once only if it ends without a commit. If the user declines, do not offer again.";
    }
    return opts.ko
      ? "[llmwiki save hint — 모델용] 의미 있는 결정이 있었다면 작업을 마칠 때 `/wiki-save`를 한 번 제안하라. 사용자가 원하지 않으면 다시 제안하지 마라."
      : "[llmwiki save hint — model only] If this work produced a meaningful decision, offer `/wiki-save` once when wrapping up. If the user declines, do not offer again.";
  }).text;
}

/** Is the full commit-memo note due (commit-memo.ts)? True once per session and set of memo folders
 *  (`targets`). For a commit the person `asked` for it is also true when the session's state cannot
 *  be written: repeating the note is better than losing it. For one they did not ask for it is not,
 *  or every commit would bring it, nor after they ruled out wiki edits. */
export function claimCommitMemo(repo: string, session: string, targets: string, asked = true): boolean {
  const key = digest(targets);
  let first = asked;
  const { ok } = change(repo, session, st => {
    first = st.memo !== key && (asked || !st.noWiki);
    if (first) st.memo = key;
    return "";
  });
  return ok ? first : asked;
}

/** The person ruled out wiki edits: commits of this session that they do not ask for bring no note. */
export function recordWikiBan(repo: string, session: string): void {
  change(repo, session, st => {
    st.noWiki = true;
    return "";
  });
}

/** A compaction took the note with it: the next commit brings the full one again. */
export function forgetCommitMemo(repo: string, session: string): void {
  change(repo, session, st => {
    delete st.memo;
    return "";
  });
}

/** Explicit warm assertion, after successful close-out or a clear refusal. Enqueue is neither. */
export function recordSaveNudgeEvent(repo: string, session: string, event: SaveNudgeEvent): boolean {
  if (event !== "completed" && event !== "declined") return false;
  return change(repo, session, st => {
    st.terminal = event;
    return "";
  }).ok;
}
