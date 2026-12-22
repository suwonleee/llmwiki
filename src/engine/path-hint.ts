// How a person puts `llmwiki` on PATH for good, and how to spell the command until they have.
//
// Setup printed an `export PATH=…` that ended with the terminal, in the middle of 100+ lines, and the
// next command in the README then failed with "command not found".
import { basename, delimiter, join } from "node:path";

const PLAIN = /^[\w@%+=:,./-]+$/;
const quote = (value: string): string => `'${value.replaceAll("'", `'"'"'`)}'`;
const underHome = (path: string, home: string): string | null => {
  const rest = path.startsWith(`${home}/`) ? path.slice(home.length + 1) : "";
  return PLAIN.test(rest) ? rest : null;
};

export const onPath = (dir: string, env: Record<string, string | undefined> = process.env): boolean =>
  (env.PATH ?? "").split(delimiter).includes(dir);

/** A path every shell reads the same way: `~/…` under the home folder, quoted when it has to be. */
export function spell(path: string, home: string): string {
  const rest = underHome(path, home);
  return rest !== null ? `~/${rest}` : PLAIN.test(path) ? path : quote(path);
}

/** `run`: one command that lasts, for the shell this person logs in with. `add`: a line for the
 *  startup file of a shell we do not know, or for a folder that a one-liner could misquote. */
export function pathCommand(dir: string, home: string, env: Record<string, string | undefined> = process.env, platform: string = process.platform): { how: "run" | "add"; command: string } {
  const rest = underHome(dir, home);
  if (rest === null && !PLAIN.test(dir)) return { how: "add", command: `export PATH=${quote(dir)}:"$PATH"` };
  const line = `export PATH="${rest !== null ? `$HOME/${rest}` : dir}:$PATH"`;
  const shell = basename(env.SHELL ?? "");
  if (shell === "fish") return { how: "run", command: `fish_add_path ${spell(dir, home)}` };
  const startup = shell === "zsh" ? (env.ZDOTDIR ? spell(join(env.ZDOTDIR, ".zshrc"), home) : "~/.zshrc")
    : shell === "bash" ? (platform === "darwin" ? "~/.bash_profile" : "~/.bashrc") : null;
  return startup ? { how: "run", command: `echo '${line}' >> ${startup}` } : { how: "add", command: line };
}
