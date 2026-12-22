// The engine when it runs from a plugin's folder instead of a clone.
//
// A harness unpacks a plugin into a folder named after its version (…/plugins/cache/<marketplace>/
// <plugin>/0.16.0) and removes the old one after an update. The plugin brings its own hooks and
// commands, so there is nothing to install from here, and whatever is installed anyway breaks at the
// next update: settings.json then names a folder that is gone, and the new version's hooks stand
// aside for those entries (hooks/*-inject.sh).
import { copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { OWNED_MARK } from "./claude-commands.ts";
import { CLONE_ROOT } from "./paths.ts";

const PLUGIN_FOLDER = /[\\/]plugins[\\/]+cache[\\/]/;
const OUR_HOOK = /hooks[\\/]+(?:sessionstart|userpromptsubmit|pretooluse)-inject\.sh/;

export const isPluginCopy = (root: string = CLONE_ROOT): boolean => PLUGIN_FOLDER.test(root);

/** For the installers: end here when this copy belongs to a plugin. */
export function refuseInPluginCopy(): void {
  if (!isPluginCopy()) return;
  console.error(`🔴 this copy belongs to a plugin (${CLONE_ROOT}).`);
  console.error("   The plugin brings its own hooks and commands, and its next update removes this folder.");
  console.error("   For the full install: git clone https://github.com/suwonleee/llmwiki.git && llmwiki/setup.sh");
  process.exit(1);
}

type Block = { hooks?: { command?: string }[] };

/** What an earlier repair tied to a plugin's folder in one Claude profile. `remove` takes exactly
 *  that away, keeping a backup of settings.json; it throws when the file cannot be read or written. */
export function pluginLeftovers(profile: string, remove = false): { hooks: number; commands: number; backup: string } {
  const path = join(profile, "settings.json");
  const text = readFileSync(path, "utf8");
  const settings = JSON.parse(text) as { hooks?: Record<string, Block[]> };
  let hooks = 0;
  for (const [event, blocks] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(blocks)) continue;
    const kept = blocks.flatMap((block) => {
      const own = (block.hooks ?? []).filter((h) => !(PLUGIN_FOLDER.test(h.command ?? "") && OUR_HOOK.test(h.command ?? "")));
      hooks += (block.hooks ?? []).length - own.length;
      return own.length === (block.hooks ?? []).length ? [block] : own.length ? [{ ...block, hooks: own }] : [];
    });
    if (kept.length) settings.hooks![event] = kept;
    else if (blocks.length) delete settings.hooks![event];
  }
  const folder = join(profile, "commands");
  let files: string[] = [];
  try {
    files = readdirSync(folder).filter((f) => /^wiki-[a-z]+\.md$/.test(f)).filter((f) => {
      const body = readFileSync(join(folder, f), "utf8");
      return body.includes(OWNED_MARK) && PLUGIN_FOLDER.test(body);
    });
  } catch {
    /* no commands folder */
  }
  let backup = "";
  if (remove) {
    if (hooks) {
      backup = `${path}.bak.${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
      copyFileSync(path, backup);
      writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`);
    }
    for (const f of files) rmSync(join(folder, f));
  }
  return { hooks, commands: files.length, backup: basename(backup) };
}
