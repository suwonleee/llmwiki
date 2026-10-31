// Update orchestration — deterministic scaffolding around the LLM write step.
// Owns only deterministic parts: watermark state, incremental extraction, wiki
// skeleton + log bookkeeping.
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import * as capture from "./capture.ts";
import { today as todayLocal } from "./today.ts";
import { getConfig, logDirs, pickLangValue, resolveWikiLang, type WikiConfig } from "./config.ts";
import { render } from "./extract.ts";
import { readUpdatePage, clearUpdatePages, renderUpdatePages, type PageInfo } from "./update-pages.ts";
import { isSubagentTranscript, sourceForKind, sourceForPath } from "./source.ts";
import { WikiIndex } from "./db.ts";
import { sameRepository } from "./enrollment.ts";
import { appendRepoFile, ensureRepoDir, readRepoFile, repoFileExists, writeRepoFile } from "./repo-write.ts";
import { screenSecrets } from "./screen.ts";
import { insertLogEntry, isLegacyLog, isoLocal, renderLog } from "./okf.ts";
import { LOG_BODY, LOG_HEADING, bundleFiles, engineActor, writeIndexes } from "./okf-bundle.ts";

// Every repository path in this module is expressed relative to the repo root and resolved by
// the boundary (repo-write.ts) — never joined onto the root by hand.
const wikiRel = (...parts: string[]): string => join("docs", "wiki", ...parts);

// Wiki categories: numbered by reading order.
// The LLM writes all of these by summarizing what the HUMAN decided/realized in the
// session — useful for next work, not noise.
//   1_direction = the project's big direction/strategy (and shifts in it)
//   2_milestone = work progress + what's next (execution/measurement facts + TODOs)
//   3_decision  = ADR — a problem the human faced, alternatives weighed, the choice made
//   4_insight   = realizations/lessons while working with the human (what made results better)
// Plus a special human-judgment queue (not a content category):
//   0_review    = items needing human judgment (auto-quarantine + LLM-posed questions);
//                 resolved files are deleted. Always surfaced to the terminal.
// All of these come from the resolved config (per repo): log categories = logDirs(cfg),
// queue = cfg.queueDir, topic encyclopedia = cfg.topicDir (built by consolidate.ts).

function basename(p: string): string {
  const parts = resolve(p).split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1]! : p;
}

export function enqueue(ws: string, transcriptPath: string, sessionId: string | null): void {
  const source = sourceForPath(transcriptPath);
  capture.enqueue(transcriptPath, sessionId, resolve(ws), 0, source.kind, () =>
    isSubagentTranscript(source.kind, transcriptPath),
  );
}

export function pending(ws: string): capture.CaptureRow[] {
  return capture.pending(resolve(ws));
}

export interface NextIncrement extends PageInfo {
  rendered: string;
  newOffset: number;
  cwd: string | null;
  sessionId: string | null;
  nUsers: number;
  nAssistants: number;
  touched: Record<string, number>; // git roots this segment's mutations landed in (extract.ts)
}

/**
 * Transcript material crosses a trust boundary when update-next prints it back into a model
 * context. Screen it before that boundary for every harness, not only when an excerpt is later
 * persisted. A secret-only fragment has no useful evidence left after redaction, so omit it.
 */
export function screenTranscriptMaterial(text: string): string | null {
  const screened = screenSecrets(text);
  return screened.gutted ? null : screened.text;
}

/**
 * Header lines answering "where did the work happen?" — the question `cwd=` structurally cannot
 * answer (capture buckets by session cwd, so bucket and cwd agree by construction even when every
 * edit went to another repo). One line lists the mutated git roots; a second, advisory line
 * appears only when the dominant root is NOT the queue repo — the exact silent-misfiling shape a
 * home-enrolled setup produces. English on purpose: this rides the extract, which is LLM-facing.
 */
export function renderRouteLines(ws: string, touched: Record<string, number> | undefined): string[] {
  const entries = Object.entries(touched ?? {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return [];
  const lines = [`# touched: ${entries.map(([root, n]) => `${root}(${n})`).join(" · ")}`];
  const [topRoot, topCount] = entries[0]!;
  const wsRoot = resolve(ws);
  // Linked worktrees of the queue repo are the SAME repository: a worktree session files into the
  // main tree's backlog by design (captureBucket), so its edits landing under the worktree path
  // are not a misroute. Only a genuinely different repository (another git common dir) warns.
  if (topRoot !== wsRoot && !sameRepository(topRoot, wsRoot)) {
    lines.push(
      `# ⚠ route: ${topCount} of this segment's file mutations happened under ${topRoot}, not ${wsRoot} — ` +
        `file the session into THAT repo's wiki, then advance the watermark where the transcript is queued ` +
        `(llmwiki update-done ${wsRoot} <transcript> <offset>).`,
    );
  }
  return lines;
}

export function nextIncrement(ws: string, transcriptPath: string, page = 1): NextIncrement {
  // Another home's spelling of a queued transcript continues from the queued row's watermark.
  transcriptPath = capture.canonicalQueuePath(transcriptPath, ws);
  const offset = capture.getOffset(transcriptPath);
  // Capture-time source_kind is the queue contract. This keeps update-next harness-neutral
  // even after a transcript moves or the user's active harness profile changes.
  const source = sourceForKind(capture.getSourceKind(transcriptPath));
  return readUpdatePage(transcriptPath, offset, page, () => {
    const inc = source.parse(transcriptPath, offset, { cap: Infinity, minChars: 0 });
    inc.users = inc.users.flatMap((turn) => {
      const text = screenTranscriptMaterial(turn.text);
      return text === null ? [] : [{ ...turn, text }];
    });
    inc.assistants = inc.assistants.flatMap((turn) => {
      const text = screenTranscriptMaterial(turn.text);
      return text === null ? [] : [{ ...turn, text }];
    });
    new WikiIndex(ws).registerTranscript(transcriptPath, inc.sessionId);
    return {
      rendered: render(inc),
      pageBodies: renderUpdatePages(inc),
      newOffset: inc.newOffset,
      cwd: inc.cwd,
      sessionId: inc.sessionId,
      nUsers: inc.users.length,
      nAssistants: inc.assistants.length,
      touched: inc.touched ?? {},
    };
  });
}

/**
 * Why `update-done` must refuse this watermark, or null. A filed (non-skipped) mark has to carry
 * the exact `new_offset` the last `update-next` issued for the transcript — the only evidence that
 * an extract was produced for the range being closed. `--skipped` stays permissive (skipping is a
 * judgment, not a claim of filing) but can still never point past the end of the transcript.
 */
export function updateDoneProblem(transcriptPath: string, newOffset: number, skipped: boolean): string | null {
  if (!Number.isInteger(newOffset) || newOffset < 0) return `offset must be a non-negative integer (got ${newOffset})`;
  const issued = capture.issuedOffset(transcriptPath);
  // A compressed rollout (foo.jsonl → foo.jsonl.zst) is watermarked in DECOMPRESSED bytes, so its
  // on-disk size is no bound; the offset update-next issued is.
  // A transcript already rotated away (retention prune) has no extent either: the issued offset —
  // or nothing — bounds it, so an expired session can still be closed with --skipped.
  const { size, compressed, missing } = capture.transcriptExtent(transcriptPath);
  const bound = compressed || missing ? (issued ?? Number.POSITIVE_INFINITY) : size;
  if (newOffset > bound) return `offset ${newOffset} is past the end of the transcript (${bound} bytes)`;
  // Never rewind: a watermark another path (reconcile, autoupdate) already advanced past this
  // offset would re-pend the gap as "grew" and file it twice.
  const current = capture.getOffset(transcriptPath);
  if (newOffset < current) return `offset ${newOffset} is behind the current watermark (${current})`;
  if (skipped) return null;
  const rerun = "run `llmwiki update-next <repo> <transcript>`, read the extract, then pass its new_offset";
  if (newOffset === 0 && (size > 0 || compressed)) {
    return `offset 0 on a non-empty transcript marks nothing as filed — ${rerun} (or use --skipped)`;
  }
  if (issued === null) return `no update-next extract was issued for this transcript — ${rerun}`;
  if (issued !== newOffset) {
    return `offset ${newOffset} is not the new_offset update-next last issued (${issued}) — ${rerun}`;
  }
  return null;
}

export function markUpdated(ws: string, transcriptPath: string, newOffset: number, skipped = false): void {
  transcriptPath = capture.canonicalQueuePath(transcriptPath, ws); // same row update-next issued against
  const problem = updateDoneProblem(transcriptPath, newOffset, skipped);
  if (problem) throw new Error(`update-done refused: ${problem}`);
  capture.mark(transcriptPath, newOffset, skipped ? "skipped" : "distilled");
  // An issuance proves one extract; once spent it must not vouch for a later close-out.
  capture.clearIssuedOffset(transcriptPath);
  clearUpdatePages(transcriptPath);
}

export function ensureSkeleton(ws: string, cfg: WikiConfig = getConfig(resolve(ws))): void {
  const root = resolve(ws);
  // Skeleton template language adapts to LLMWIKI_LANG (default English, Korean when set) — a
  // fresh adopter's wiki should start in their language. (Page CONTENT later matches the conversation.)
  // Directory creation goes through the boundary: a `docs` or `docs/wiki` symlink planted by
  // someone else's commit must not become the place a fresh skeleton is scaffolded into.
  ensureRepoDir(root, wikiRel());
  for (const c of logDirs(cfg)) ensureRepoDir(root, wikiRel(c));
  ensureRepoDir(root, wikiRel(cfg.queueDir));
  // The topic encyclopedia (5_topic): per-concept living pages built by consolidate.ts.
  // A different axis from the numbered log categories — created here so a fresh wiki is ready.
  ensureRepoDir(root, wikiRel(cfg.topicDir));
  // The quiz layer (6_quiz): the HUMAN-side memory loop (ledger + session records, written by
  // /wiki-quiz + quiz-record). Deliberately excluded from index/search/cold-start — see quiz.ts.
  ensureRepoDir(root, wikiRel(cfg.quizDir));
  const name = basename(root);
  const today = todayLocal();
  const lang = resolveWikiLang(root, cfg); // unset config → this session's own language
  const overview = wikiRel(cfg.files.overview);
  // A wiki scaffolded now starts as an OKF v0.2 bundle (typed pages, generated stamps, a root
  // index.md declaring okf_version). An existing pre-OKF wiki is never flipped here — that is
  // `llmwiki okf --commit`, run by a person — so only a fresh skeleton writes the root index.
  const fresh =
    !repoFileExists(root, overview) && !repoFileExists(root, wikiRel(cfg.files.l0)) && bundleFiles(root).length === 0;
  const stamp = `generated: { by: ${engineActor()}, at: ${isoLocal()} }\n`;
  if (!repoFileExists(root, overview) && !repoFileExists(root, wikiRel(cfg.files.l0))) {
    writeRepoFile(
      root,
      overview,
      `---\ntype: Overview\ntitle: Overview — ${name}\ndescription: Front page / cold-start context for ${name}\n` +
        `date: ${today}\ntags: [overview, meta]\n${stamp}---\n\n` +
        pickLangValue<(project: string) => string>(
          {
            en: (project) =>
              `This wiki is the living knowledge of the **${project}** project (it auto-accumulates as you work).\n\n` +
              "## Direction (human-confirmed)\n\n## Key Findings\n\nNo sources condensed yet.\n\n## Recent Updates\n\n",
            ko: (project) =>
              `이 위키는 **${project}** 프로젝트의 살아있는 지식이다 (작업할수록 자동 누적).\n\n` +
              "## 방향성 (사람 확인)\n\n## Key Findings\n\n아직 update된 소스 없음.\n\n## Recent Updates\n\n",
            ja: (project) =>
              `このウィキは **${project}** プロジェクトの生きた知識です（作業するほど自動で蓄積されます）。\n\n` +
              "## 方向性（人が確認）\n\n## Key Findings\n\nまだ要約されたソースはありません。\n\n## Recent Updates\n\n",
            zh: (project) =>
              `本 wiki 是 **${project}** 项目的活知识（随着工作自动积累）。\n\n` +
              "## 方向（由人确认）\n\n## Key Findings\n\n尚未归纳任何来源。\n\n## Recent Updates\n\n",
          },
          lang,
        )(name),
    );
  }
  const cs = wikiRel(cfg.files.l0);
  if (!repoFileExists(root, cs)) {
    writeRepoFile(
      root,
      cs,
      `---\ntype: Current State\ntitle: Current State — ${name} (L0)\n` +
        pickLangValue(
          {
            en: "description: cold-start L0 — a one-glance snapshot of 'now' and 'next' (human-owned)\n",
            ko: "description: cold-start L0 — '지금'과 '다음'의 한눈 스냅샷 (사람이 소유·승격)\n",
            ja: "description: cold-start L0 — 「現在」と「次」の一目スナップショット（人が所有）\n",
            zh: "description: cold-start L0 — “现在”与“下一步”的一眼快照（由人所有）\n",
          },
          lang,
        ) +
        `tags: [current-state, L0, meta]\n${stamp}---\n\n` +
        pickLangValue(
          {
            en:
              "> **L0 (current state) is the judgment layer — the human owns it.** The LLM only *proposes* 'now/next'\n" +
              "> updates during /wiki-save·/wiki-deep; direction and absolute rules are confirmed by the human. (fork template placeholder)\n\n" +
              "## Direction (human-confirmed)\n\n- <big project direction — human changes only>\n\n" +
              "## Active rules (human-confirmed)\n\n- <a standing convention or prohibition, one line> — <link to its 3_decision page>\n\n" +
              "## Now (TL;DR)\n\n- <current core state in one line>\n    - <necessary evidence or condition>\n\n" +
              "## Next (remaining work)\n\n- <immediate next action>\n    - <owner, blocker, or completion condition>\n",
            ko:
              "> **L0(현재 상태)는 판단층 — 사람이 소유한다.** LLM은 `/wiki-save`·`/wiki-deep` 때 '지금/다음'\n" +
              "> 갱신을 *제안*만 하고, 방향성·절대 규칙은 사람이 확정한다. (포크용 템플릿 플레이스홀더)\n\n" +
              "## 방향성 (사람 확정)\n\n- <프로젝트의 큰 방향 — 사람만 변경>\n\n" +
              "## 유효 규칙 (사람 확정)\n\n- <계속 지킬 컨벤션·금지 사항 한 줄> — <3_decision 페이지 링크>\n\n" +
              "## 지금 (TL;DR)\n\n- <현재 핵심 상태 한 줄>\n    - <필요한 근거·조건>\n\n" +
              "## 다음 (남은 작업)\n\n- <바로 다음 할 일>\n    - <담당·차단 요인·완료 조건>\n",
            ja:
              "> **L0（現在の状態）は判断層 — 人が所有します。** LLM は `/wiki-save`・`/wiki-deep` の際に「現在/次」の\n" +
              "> 更新を*提案*するだけで、方向性と絶対ルールは人が確定します。（フォーク用テンプレートのプレースホルダ）\n\n" +
              "## 方向性（人が確定）\n\n- <プロジェクトの大きな方向 — 人のみ変更>\n\n" +
              "## 有効なルール（人が確定）\n\n- <守り続ける規約・禁止事項を一行で> — <3_decision ページへのリンク>\n\n" +
              "## 現在 (TL;DR)\n\n- <現在の核心状態を一行で>\n    - <必要な根拠・条件>\n\n" +
              "## 次 (残りの作業)\n\n- <すぐ次にやること>\n    - <担当・ブロッカー・完了条件>\n",
            zh:
              "> **L0（当前状态）是判断层 — 由人所有。** LLM 只在 `/wiki-save`·`/wiki-deep` 时*建议*“现在/下一步”的\n" +
              "> 更新；方向与绝对规则由人确认。（供 fork 使用的模板占位）\n\n" +
              "## 方向（由人确认）\n\n- <项目的大方向 — 仅由人修改>\n\n" +
              "## 有效规则（由人确认）\n\n- <需持续遵守的约定或禁止事项，一行> — <指向 3_decision 页面的链接>\n\n" +
              "## 现在 (TL;DR)\n\n- <用一行写清当前核心状态>\n    - <必要的依据或条件>\n\n" +
              "## 下一步 (剩余工作)\n\n- <紧接着要做的事>\n    - <负责人·阻塞点·完成条件>\n",
          },
          lang,
        ),
    );
  }
  const log = wikiRel(cfg.files.log);
  if (!repoFileExists(root, log)) {
    // OKF reserves log.md (§9): `## YYYY-MM-DD` groups, newest first; the intro rides in frontmatter.
    writeRepoFile(root, log, renderLog([], LOG_HEADING, pickLangValue(LOG_BODY, lang)));
  }
  // Team-safety files (idempotent; harmless solo). Without these, a shared project commits the
  // SQLite index (binary merge conflicts) and concurrent log.md appends conflict on every merge.
  //   .gitignore    — .llmwiki/ is a derived, regenerable index; never commit it.
  //   .gitattributes — log.md is append-only, so merge=union concatenates concurrent appends
  //                    instead of conflicting (ecosystem-proven: OmegaWiki/AutoSci).
  _ensureLine(root, ".gitignore", ".llmwiki/");
  _ensureLine(root, ".gitattributes", "docs/wiki/log.md merge=union");
  //   index.md — generated listings; a union merge is repaired by the next `llmwiki index`.
  _ensureLine(root, ".gitattributes", "docs/wiki/**/index.md merge=union");
  //   .mailmap — authorship is READ from git rather than cached in frontmatter (decision
  //              2026-07-10), and git's own answer is wrong by default: one person committing
  //              from a work and a personal profile shows up as two contributors. .mailmap is
  //              git's built-in fix, and `%aN`/`%aE` honor it everywhere. Seeded with this
  //              machine's identity as a worked example the team can extend.
  _ensureMailmap(root);
  ensurePrivateDirs(root, cfg);
  if (fresh) {
    try {
      writeIndexes(root, cfg);
    } catch {
      /* the listing is regenerated by every `llmwiki index`; never fail a scaffold over it */
    }
  }
}

// Personal overlay (config [private] dirs): full local wiki citizens — indexed, searched,
// quizzed, linted — that never ship. The engine owns the git fencing (idempotent ignore lines),
// so "shared wiki, personal pages" costs no manual .gitignore discipline and no `git add .`
// accident surface; a committed config makes the convention team-wide. An empty list (the
// default) changes nothing — the team feature stays additive and silent for solo use.
export function ensurePrivateDirs(root: string, cfg: WikiConfig): void {
  for (const d of cfg.privateDirs) {
    ensureRepoDir(root, wikiRel(d));
    _ensureLine(root, ".gitignore", `docs/wiki/${d}/`);
  }
}

// Seed .mailmap with a commented example plus this machine's identity, so `git log --format=%aN`
// (and anything reading it) collapses a person's several git identities into one. Idempotent and
// additive: an existing file is never rewritten, and a missing git identity writes only the note.

function _ensureMailmap(root: string): void {
  if (repoFileExists(root, ".mailmap")) return;
  const name = _gitConfig("user.name");
  const email = _gitConfig("user.email");
  const header =
    "# Canonical identities for `git log --format=%aN` (authorship is read from git, never cached\n" +
    "# in page frontmatter). One line per alias:  Canonical Name <canonical@email>  Alias <alias@email>\n";
  const seed = name && email ? `${name} <${email}> ${name} <${email}>\n` : "";
  try {
    writeRepoFile(root, ".mailmap", header + seed);
  } catch {
    /* unwritable repo root → skip; scaffolding must never break a close-out */
  }
}

function _gitConfig(key: string): string {
  try {
    const r = spawnSync("git", ["config", key], { encoding: "utf-8" });
    return r.status === 0 ? (r.stdout ?? "").replace(/[\r\n]+/g, " ").trim() : "";
  } catch {
    return "";
  }
}

// Append `line` to `file` unless an identical line already exists; create the file if missing.
// Never rewrites existing content — safe on user-owned files.
function _ensureLine(root: string, file: string, line: string): void {
  try {
    const cur = readRepoFile(root, file);
    if (cur !== null) {
      if (cur.split("\n").some((l) => l.trim() === line)) return;
      appendRepoFile(root, file, (cur.endsWith("\n") || cur === "" ? "" : "\n") + line + "\n");
    } else {
      writeRepoFile(root, file, line + "\n");
    }
  } catch {
    /* fail-safe: never let a bookkeeping nicety break skeleton creation */
  }
}

export function appendLog(ws: string, kind: string, title: string, bullets: string[], date: string, cfg: WikiConfig = getConfig(resolve(ws))): void {
  const root = resolve(ws);
  const log = wikiRel(cfg.files.log);
  if (!repoFileExists(root, log)) ensureSkeleton(ws, cfg);
  const text = readRepoFile(root, log) ?? "";
  if (isLegacyLog(text)) {
    // A wiki not yet converted keeps its append-only, oldest-first form until `llmwiki okf`.
    const block = [`\n## [${date}] ${kind} | ${title}`];
    for (const b of bullets) block.push(`- ${b}`);
    appendRepoFile(root, log, block.join("\n") + "\n");
    return;
  }
  const lang = resolveWikiLang(root, cfg);
  const entry = { date, kind, title, detail: bullets.map((b) => `- ${b}`) };
  writeRepoFile(root, log, insertLogEntry(text, entry, LOG_HEADING, pickLangValue(LOG_BODY, lang)));
}
