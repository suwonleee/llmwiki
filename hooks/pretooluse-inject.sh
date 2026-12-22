#!/bin/bash
# llmwiki PreToolUse edit-time rule injection (matcher: Edit|Write|MultiEdit|NotebookEdit|Bash).
#
# Thin Claude-Code adapter: the logic lives in the engine (src/engine/edit-rules.ts). Claude Code
# pipes the hook payload JSON ({session_id, cwd, tool_name, tool_input.file_path | .command,
# agent_id?, ...}) on stdin; we forward it untouched to the lightweight hook entrypoint. For Bash
# the engine first decides from the command string whether it writes a file at all
# (src/engine/bash-writes.ts); a read-only command is silent before any wiki read.
#
# Output contract: SILENT (zero bytes) unless a human-confirmed rule whose `applies_to` globs match
# the target file has not yet been shown in this session, or the command commits (below). By LLMWIKI_EDIT_RULES:
#   gate (default) → {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny",
#                     "permissionDecisionReason":"<rules> … retry the same edit|command."}} — once per rule
#                     and per path, so the retry passes
#   advise         → {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"<rules>"}}
#   off            → nothing
# A `git commit` in a session that has not had the commit-memo note (src/engine/commit-memo.ts) gets it
# once, always as additionalContext: a commit is never denied. LLMWIKI_SAVE_NUDGE=off turns it off.
# Fail-safe: any error → silent exit 0, which lets the edit run.
set +e

# Engine subprocesses (`claude -p` WRITE/VERIFY passes, src/engine/claude.ts) must not be steered
# by the project's rules. Mirrors the other two adapters.
[ -n "$LLMWIKI_ENGINE_SUBPROCESS" ] && exit 0

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
PROJ="${CLAUDE_PROJECT_DIR:-$PWD}"
. "$ROOT/hooks/find-bun.sh"

# Plugin-context guard (mirrors userpromptsubmit-inject.sh): when the FULL install is also wired,
# its own hook already serves this edit — a second copy would gate it twice.
if [ -n "$CLAUDE_PLUGIN_ROOT" ]; then
  for W in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json" "${CODEX_HOME:-$HOME/.codex}/hooks.json"; do
    grep -o "[^'\" ]*hooks/pretooluse-inject.sh" "$W" 2>/dev/null | grep -qv '/plugins/cache/' && exit 0
  done
fi

[ -n "$BUN" ] && "$BUN" "$ROOT/src/hook-cli.ts" edit-context-hook "$PROJ" 2>/dev/null
exit 0
