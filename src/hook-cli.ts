#!/usr/bin/env bun
// Lightweight automatic-hook entrypoint.
//
// The public CLI imports every maintenance/evaluation surface before dispatch. That is appropriate
// for a human command and wasteful on a synchronous per-turn hook. This entrypoint imports only the
// selected automatic path, after the enrollment gate where possible, and preserves the same silence
// and JSON-envelope contracts as `src/cli.ts`.

import { homedir } from "node:os";
import { resolve } from "node:path";

type Payload = Record<string, unknown>;

function valueFlag(name: string): string {
  const index = Bun.argv.indexOf(name);
  return index >= 0 ? String(Bun.argv[index + 1] ?? "") : "";
}

function hasFlag(name: string): boolean {
  return Bun.argv.includes(name);
}

/**
 * Read the harness's hook payload, or nothing at all.
 *
 * Two cases must NOT be confused. A hook's stdin is the payload pipe and the harness closes it, so
 * reading is safe there; a terminal's stdin is not, and reading it would hang the person who ran
 * this entrypoint by hand to debug a session. `src/cli.ts` has always made that distinction before
 * touching stdin, and this entrypoint inherits its contracts.
 *
 * An absent or malformed payload is "the harness told us nothing", never "abort" — see contextHook.
 */
async function readPayload(): Promise<Payload | null> {
  if (process.stdin.isTTY) return null;
  try {
    const raw = await Bun.stdin.text();
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Payload) : null;
  } catch {
    return null;
  }
}

async function writeEnvelope(
  event: "SessionStart" | "UserPromptSubmit",
  text: string,
  systemMessage = "",
): Promise<void> {
  if (!text) return;
  const { hookEnvelope } = await import("./engine/hook-envelope.ts");
  process.stdout.write(hookEnvelope(event, text, systemMessage));
}

/**
 * The person-facing update line for this repository, or "". Rendered in the wiki's language and
 * gated for plugin installs (see humanUpdateLine). Fail-safe: a freshness check must never cost
 * the cold start.
 */
async function humanNotice(root: string): Promise<string> {
  try {
    const [{ humanUpdateLine, inPluginContext, updateAvailable }, { isRepoKorean }] = await Promise.all([
      import("./engine/update-check.ts"),
      import("./engine/config.ts"),
    ]);
    return humanUpdateLine(updateAvailable(), { ko: isRepoKorean(root), pluginContext: inPluginContext() });
  } catch {
    return "";
  }
}

async function enabled(repo: string): Promise<void> {
  const { isEnrolled } = await import("./engine/enrollment.ts");
  if (!isEnrolled(repo || process.cwd())) process.exitCode = 1;
}

async function contextHook(repo: string): Promise<void> {
  if ((process.env.LLMWIKI_ENGINE_SUBPROCESS ?? "") !== "") return;
  // A missing payload costs the ROUTE HINT, not the cold start. The payload is how a harness tells
  // us which repository and session this transcript belongs to — worth having, never a precondition
  // for reading the wiki. The adapters already pass the project as a positional, and `cli.ts` fell
  // back to it here; treating an unparseable payload as "return silently" instead would mean any
  // harness that starts a session without one loses its work memory and reports nothing at all.
  const payload = await readPayload();
  const target = String(payload?.cwd ?? "").trim() || repo || process.cwd();
  const sessionId = String(payload?.session_id ?? "").trim();
  const transcript = String(payload?.transcript_path ?? "").trim();
  const { inspectEnrollment, isEnrolled } = await import("./engine/enrollment.ts");
  if (!isEnrolled(target)) return;
  const status = inspectEnrollment(target);
  if (transcript && status.worktree) {
    // The adapter registry decides which parser owns this transcript — the same probe the daemon
    // and `save-current` use. A path substring cannot: Codex Desktop relocates CODEX_HOME per
    // signed-in account (…/orca/codex-accounts/<uuid>/home/sessions/…), so "/.codex/" never
    // appears and a Codex rollout was hinted as claude-jsonl — `save-current` then parsed it with
    // the Claude parser and extracted zero turns (measured 2026-09-05, Codex 0.153.4). SessionStart
    // runs once per session, so the registry import costs nothing per turn.
    const [{ resolve }, capture, { routeHintKind }] = await Promise.all([
      import("node:path"),
      import("./engine/capture.ts"),
      import("./engine/source.ts"),
    ]);
    capture.recordRouteHint(resolve(transcript), target, sessionId || null, routeHintKind(transcript));
  }
  const [{ wikiRootFor }, { buildContext }, { recordEmission }] = await Promise.all([
    import("./engine/wiki-root.ts"),
    import("./engine/context.ts"),
    import("./engine/observe.ts"),
  ]);
  const root = wikiRootFor(target, status.worktree);
  if (payload?.source === "compact") (await import("./engine/save-nudge.ts")).forgetCommitMemo(root, sessionId);
  const out = buildContext(root);
  if (out && sessionId) recordEmission(root, sessionId, "cold_start", out);
  // The update notice already rides inside `out` for the model; this is the same fact for the
  // PERSON, on the channel both harnesses display. Only ever alongside real context.
  await writeEnvelope("SessionStart", out, out ? await humanNotice(root) : "");
}

async function turnContextHook(repo: string): Promise<void> {
  if ((process.env.LLMWIKI_ENGINE_SUBPROCESS ?? "") !== "") return;
  const payload = await readPayload();
  if (!payload) return; // no prompt, nothing to retrieve for — the same silence as an empty one
  if (String(payload.agent_type ?? "").trim() || String(payload.agent_id ?? "").trim()) return;
  const prompt = String(payload.prompt ?? "");
  if (!prompt) return;
  const sessionId = String(payload.session_id ?? "");
  const target = String(payload.cwd ?? "").trim() || repo || process.cwd();
  const [{ inspectEnrollment, isEnrolled }, { wikiRootFor }, { buildTurnContext }, { recordEmission }] =
    await Promise.all([
      import("./engine/enrollment.ts"),
      import("./engine/wiki-root.ts"),
      import("./engine/turncontext.ts"),
      import("./engine/observe.ts"),
    ]);
  if (!isEnrolled(target)) return;
  const root = wikiRootFor(target, inspectEnrollment(target).worktree);
  const out = buildTurnContext(root, prompt, sessionId);
  if (out) recordEmission(root, sessionId, "turn_context", out);
  await writeEnvelope("UserPromptSubmit", out);
}

/**
 * PreToolUse (Edit|Write|MultiEdit|NotebookEdit|Bash): the human-confirmed rules whose `applies_to`
 * globs match the file about to be edited (engine/edit-rules.ts). Unlike turn-context, subagents
 * ARE served — they edit code too, and the rule has to reach whichever context is editing.
 *
 * Bash fires on every shell command, so "is this command a write, and of what?" is answered first,
 * by a pure string scan (engine/bash-writes.ts) — a read-only command exits before the enrollment
 * check, the edit-rules module or any wiki read is loaded.
 */
async function editContextHook(repo: string): Promise<void> {
  if ((process.env.LLMWIKI_ENGINE_SUBPROCESS ?? "") !== "") return;
  const payload = await readPayload();
  if (!payload) return;
  const input = payload.tool_input;
  const tool = typeof input === "object" && input !== null ? (input as Payload) : {};
  const sessionId = String(payload.session_id ?? "").trim();
  if (!sessionId) return;
  const target = String(payload.cwd ?? "").trim() || repo || process.cwd();
  const command = String(tool.command ?? "");
  let filePath = "";
  let bashTargets: string[] | undefined;
  let commitDir: string | null = null;
  if (payload.tool_name === "Bash") {
    const { bashWriteTargets, commitDirectory } = await import("./engine/bash-writes.ts");
    bashTargets = bashWriteTargets(command);
    commitDir = commitDirectory(command);
    if (!bashTargets.length && commitDir === null) return;
  } else {
    filePath = String(tool.file_path ?? tool.notebook_path ?? "").trim();
    if (!filePath) return;
  }
  const { buildEditRules, editRulesMode } = await import("./engine/edit-rules.ts");
  const mode = editRulesMode();
  const root = mode === "off" || bashTargets?.length === 0 ? null : await enrolledRoot(target);
  const rules = root === null ? null : await buildEditRules({
    root,
    sessionId,
    agentId: String(payload.agent_id ?? "").trim(),
    filePath,
    bashTargets,
    cwd: target,
    mode,
  });
  // A denied command does not run, so its commit is told about on the retry.
  const memo = commitDir === null || rules?.deny ? "" : await commitNote(resolve(target, commitDir.replace(/^~(?=\/|$)/, homedir())), sessionId, command);
  if (!rules && !memo) return;
  // Both are already marked shown, so delivery comes first; the ledger line is observability.
  const { preToolUseEnvelope } = await import("./engine/hook-envelope.ts");
  process.stdout.write(preToolUseEnvelope([rules?.text, memo].filter(Boolean).join("\n"), rules?.deny ?? false));
  if (!rules || root === null) return;
  const { recordEmission } = await import("./engine/observe.ts");
  recordEmission(root, sessionId, "edit_rules", rules.text);
}

/** The wiki root an automatic hook may read for `dir`, or null when that project is not enrolled. */
async function enrolledRoot(dir: string): Promise<string | null> {
  const [{ inspectEnrollment, isEnrolled }, { wikiRootFor }] = await Promise.all([
    import("./engine/enrollment.ts"),
    import("./engine/wiki-root.ts"),
  ]);
  return isEnrolled(dir) ? wikiRootFor(dir, inspectEnrollment(dir).worktree) : null;
}

/** The memo note for a commit made in `dir`, which need not be the session's project: that project's
 *  own wiki decides. It must never cost a commit, so any failure is silence. */
async function commitNote(dir: string, sessionId: string, command: string): Promise<string> {
  try {
    const root = await enrolledRoot(dir);
    if (root === null) return "";
    const { unaskedCommitNote } = await import("./engine/commit-memo.ts");
    return unaskedCommitNote(root, sessionId, command);
  } catch {
    return "";
  }
}

async function openCodeContext(repo: string): Promise<void> {
  const prompt = valueFlag("--prompt");
  const sessionId = valueFlag("--session");
  const { inspectEnrollment, isEnrolled } = await import("./engine/enrollment.ts");
  if (!isEnrolled(repo)) {
    process.exitCode = 1;
    return;
  }
  const [{ wikiRootFor }, { buildContext }, { buildTurnContext }, { commitMemoLine }, { recordEmission }] = await Promise.all([
    import("./engine/wiki-root.ts"),
    import("./engine/context.ts"),
    import("./engine/turncontext.ts"),
    import("./engine/commit-memo.ts"),
    import("./engine/observe.ts"),
  ]);
  const root = wikiRootFor(repo, inspectEnrollment(repo).worktree);
  const cold = hasFlag("--include-cold") ? buildContext(root) : "";
  const turn = prompt ? buildTurnContext(root, prompt, sessionId, { forgets: true }) : "";
  if (cold) recordEmission(root, sessionId, "cold_start", cold);
  if (turn) recordEmission(root, sessionId, "turn_context", turn);
  // `notice` is the person-facing update line for the plugin to show as a toast; it travels only
  // with the cold start, so a session hears it once.
  const notice = cold ? await humanNotice(root) : "";
  // `keep` is the part of `turn` the plugin repeats on the turn's later requests.
  process.stdout.write(JSON.stringify({ cold, turn, notice, keep: commitMemoLine(turn) }) + "\n");
}

const command = Bun.argv[2] ?? "";
const repo = Bun.argv[3] ?? "";
try {
  if (command === "enabled") await enabled(repo);
  else if (command === "context-hook") await contextHook(repo);
  else if (command === "turn-context-hook") await turnContextHook(repo);
  else if (command === "edit-context-hook") await editContextHook(repo);
  else if (command === "opencode-context") await openCodeContext(repo);
  else process.exitCode = 2;
} catch {
  // Automatic integration is fail-safe. `opencode-context` uses a nonzero status so the plugin can
  // revoke cached prompt/context state; command hooks remain silent success and never break a turn.
  if (command === "opencode-context" || command === "enabled") process.exitCode = 1;
}
