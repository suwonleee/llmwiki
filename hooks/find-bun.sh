# Sourced by the hooks. Sets BUN to the Bun that runs the engine, or to "".
#
# A shell has Bun on PATH because its startup file puts it there. Claude Code runs hooks with its own
# environment, and an editor or desktop app that was not started from a shell can have a PATH of
# system folders only: every hook was then silent, with no error anywhere. So look next at the Bun
# setup ran with (the launcher it wrote names it), then where the installers put it.
BUN="$(command -v bun)"
if [ -z "$BUN" ]; then
  for BUN in "$(sed -n "s/^exec '\([^']*\)'.*/\1/p" "${LLMWIKI_BIN_DIR:-$HOME/.local/bin}/llmwiki" 2>/dev/null)" \
    "${BUN_INSTALL:-$HOME/.bun}/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun ""; do
    [ -x "$BUN" ] && break
  done
fi
