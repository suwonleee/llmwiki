export const COMMAND_GROUPS = [
  "Project setup",
  "Index and retrieve",
  "Capture and close out",
  "Maintain the wiki",
  "Evaluate changes",
  "Human memory quiz",
] as const;

export type CommandGroup = (typeof COMMAND_GROUPS)[number];

export type CommandSpec = {
  readonly name: string;
  readonly group: CommandGroup;
  readonly usage: string;
  readonly summary: string;
};

export const COMMANDS = [
  { name: "init", group: "Project setup", usage: "init <workspace>", summary: "Enroll one Git worktree and create its wiki skeleton." },
  { name: "disable", group: "Project setup", usage: "disable <workspace>", summary: "Disable automatic integration without deleting wiki files." },
  { name: "status", group: "Project setup", usage: "status [workspace] [--details]", summary: "Explain enrollment; opt into unfolded wiki status with --details." },
  { name: "verify", group: "Project setup", usage: "verify [workspace] [--harness all|claude|codex|opencode]", summary: "Prove machine wiring and project work-memory readiness in one receipt." },
  { name: "enabled", group: "Project setup", usage: "enabled [workspace]", summary: "Return enrollment as an exit code for adapters." },
  { name: "doctor", group: "Project setup", usage: "doctor [--harness all|claude|codex|opencode] [--fix] [--installation-only]", summary: "Check the machine installation and selected harness wiring." },
  { name: "wiki-doctor", group: "Project setup", usage: "wiki-doctor [workspace] [--fix] [--date YYYY-MM-DD]", summary: "Check and safely repair one project wiki." },
  { name: "locate", group: "Project setup", usage: "locate [claude|codex|opencode] [path]", summary: "Find and verify harness transcript storage." },
  { name: "connect", group: "Project setup", usage: "connect <harness> <path> | connect <harness> --forget", summary: "Persist or forget one verified harness data location." },
  { name: "config", group: "Project setup", usage: "config [workspace]", summary: "Show the effective project conventions and validation result." },
  { name: "conventions", group: "Project setup", usage: "conventions [workspace] [--section NAME]", summary: "Render the effective authoring rules, or one on-demand skill reference section." },
  { name: "state-path", group: "Project setup", usage: "state-path <workspace> [subpath] [--ensure]", summary: "Print or create this worktree's engine-held state path." },
  { name: "migrate-state", group: "Project setup", usage: "migrate-state [--commit]", summary: "Plan or apply migration from the legacy state root." },
  { name: "purge-state", group: "Project setup", usage: "purge-state [--report|--confirm] [--orphans [--older-than DAYS]]", summary: "Describe or remove only llmwiki-owned machine state." },

  { name: "index", group: "Index and retrieve", usage: "index <workspace>", summary: "Incrementally index wiki pages and rebuild references." },
  { name: "reindex", group: "Index and retrieve", usage: "reindex <workspace>", summary: "Rebuild the project index from disk." },
  { name: "refs", group: "Index and retrieve", usage: "refs <workspace>", summary: "Rebuild the citation and wiki-link graph." },
  { name: "lint", group: "Index and retrieve", usage: "lint <workspace> [--path GLOB] [--scope SCOPE] [--errors-only]", summary: "Run deterministic wiki validation." },
  { name: "search", group: "Index and retrieve", usage: "search <workspace> <query> [--limit N] [--kind KIND]", summary: "Search distinct wiki pages through the local index." },
  { name: "context", group: "Index and retrieve", usage: "context [workspace] [--hook-event SessionStart]", summary: "Build the enrolled project's cold-start context." },
  { name: "turn-context", group: "Index and retrieve", usage: "turn-context [workspace] [--prompt TEXT] [--session ID] [--hook-event UserPromptSubmit]", summary: "Build related-page pointers for one user turn." },
  { name: "digest", group: "Index and retrieve", usage: "digest [workspace]", summary: "Render a deterministic relationship digest." },
  { name: "context-audit", group: "Index and retrieve", usage: "context-audit [workspace]", summary: "Audit always-injected agent instruction files." },
  { name: "git-rules", group: "Index and retrieve", usage: "git-rules", summary: "Print the optional repository Git conventions." },
  { name: "sync-upstream", group: "Project setup", usage: "sync-upstream", summary: "Stage upstream engine changes onto a diverged fork clone." },

  { name: "update-status", group: "Capture and close out", usage: "update-status <workspace>", summary: "List captured transcripts still awaiting close-out." },
  { name: "save-current", group: "Capture and close out", usage: "save-current <workspace> --session ID", summary: "Select the exact current session for manual close-out." },
  { name: "save-event", group: "Capture and close out", usage: "save-event <workspace> --session ID --event completed|declined", summary: "Explicitly record completed close-out or declined suggestion; enqueue is not completion." },
  { name: "injected", group: "Capture and close out", usage: "injected <workspace> --session ID", summary: "List version-bound cold-start, turn-context and edit-rule emissions for this exact session." },
  { name: "injected-feedback", group: "Capture and close out", usage: "injected-feedback <workspace> --source FILE", summary: "Immutable self-assessment JSON {session,judgments:[{page,sha256,channel,outcome:used|irrelevant|wrong|unknown,evidence}]}; omissions are unknown." },
  { name: "recheck", group: "Maintain the wiki", usage: "recheck <workspace> [--source FILE]", summary: "List LLM-owned wrong-claim checks; resolve with JSON {id,verification,evidence:[raw source/test paths]}." },
  { name: "review-input", group: "Maintain the wiki", usage: "review-input <workspace>", summary: "Prepare bounded page snapshots for explicit review by the current session without an external provider." },
  { name: "review-import", group: "Maintain the wiki", usage: "review-import <workspace> --source FILE", summary: "Import JSON {snapshot:<review-input output>,report:<Markdown>}; required headings: ## Missing concepts, ## Next questions. Validates unchanged pages; findings remain advisory." },
  { name: "freshness", group: "Maintain the wiki", usage: "freshness <workspace> --page PATH | --source FILE", summary: "Inspect source revisions; acknowledge with JSON {snapshot, verification:{verifiedBy,evidence}} after checking claims." },
  { name: "longitudinal-report", group: "Evaluate changes", usage: "longitudinal-report --source FILE", summary: "Account for ordered static/adaptive task runs from JSON {plan, receipts}, including missing failures." },
  { name: "reflection-receipt", group: "Capture and close out", usage: "reflection-receipt <workspace> --source FILE", summary: "Record exact accepted page and transcript coverage for safe reconciliation." },
  { name: "work-feedback", group: "Capture and close out", usage: "work-feedback <workspace> --source FILE | --check", summary: "Record up to two evidenced silver cases per session, or replay retrieval checks." },
  { name: "related", group: "Capture and close out", usage: "related <workspace> <transcript>", summary: "Find same-topic pending sessions as optional material." },
  { name: "update-next", group: "Capture and close out", usage: "update-next <workspace> <transcript> [--page N]", summary: "Read screened transcript pages; issue completion only after the final page." },
  { name: "update-done", group: "Capture and close out", usage: "update-done <workspace> <transcript> <offset> [--skipped]", summary: "Advance a transcript watermark after close-out." },
  { name: "update-enqueue", group: "Capture and close out", usage: "update-enqueue <workspace> <transcript> [--session ID]", summary: "Add a transcript to the close-out queue." },
  { name: "register-transcript", group: "Capture and close out", usage: "register-transcript <workspace> [transcript] [--session ID]", summary: "Register transcript files as citable provenance." },
  { name: "excerpt", group: "Capture and close out", usage: "excerpt <transcript> [--offset N] [--kind fact|judgment] [--limit N]", summary: "Mint bounded, screened evidence excerpts." },
  { name: "reconcile", group: "Capture and close out", usage: "reconcile <workspace> [--commit]", summary: "Reconcile cited sessions with the capture ledger." },
  { name: "capture-prune", group: "Capture and close out", usage: "capture-prune [--older-than DAYS]", summary: "Mark expired queue entries and prune owned exports." },
  { name: "ingest", group: "Capture and close out", usage: "ingest <workspace> <file> [--repo PATH] [--source KIND] [--commit] [--force]", summary: "Condense an explicit file without daemon discovery." },
  { name: "hermes-export", group: "Capture and close out", usage: "hermes-export <repo> [--session ID] [--out FILE] [--list]", summary: "Export a screened Hermes session for explicit ingest." },

  { name: "skeleton", group: "Maintain the wiki", usage: "skeleton <workspace>", summary: "Ensure the configured wiki structure exists." },
  { name: "autoupdate", group: "Maintain the wiki", usage: "autoupdate <workspace> [--commit] [--limit N] [--write-model MODEL] [--verify-model MODEL]", summary: "Run the gated unattended factual update pass." },
  { name: "review", group: "Maintain the wiki", usage: "review <workspace> [--commit] [--date YYYY-MM-DD] [--min-pages N] [--max-pages N] [--model MODEL] [--force] [--if-due]", summary: "Run bounded semantic review without editing existing pages." },
  { name: "consolidate", group: "Maintain the wiki", usage: "consolidate <workspace> [--commit] [--limit N]", summary: "Surface or merge durable concepts into topic pages." },
  { name: "distill-verify", group: "Maintain the wiki", usage: "distill-verify <old-snapshot.md> <new-page.md>", summary: "Check citation and conflict-callout preservation." },
  { name: "topics", group: "Maintain the wiki", usage: "topics [workspace]", summary: "Render the deterministic topic relationship view." },
  { name: "gaps", group: "Maintain the wiki", usage: "gaps <workspace> [--date YYYY-MM-DD] [--check]", summary: "Refresh or check the self-closing gap queue." },
  { name: "overview", group: "Maintain the wiki", usage: "overview <workspace> [--normalize|--check]", summary: "Normalize the bounded overview entry point." },
  { name: "okf", group: "Maintain the wiki", usage: "okf <workspace> [--commit] [--if-okf] [--actor ACTOR] | okf --bundle DIR [--json]", summary: "Check or bring the wiki to Open Knowledge Format v0.2 (dry-run by default)." },
  { name: "log-append", group: "Maintain the wiki", usage: "log-append <workspace> <kind> <title> [detail...] [--date YYYY-MM-DD]", summary: "Add one dated entry to the wiki log in its own format." },
  { name: "migrate", group: "Maintain the wiki", usage: "migrate <workspace> [--commit] [--map old=new,...]", summary: "Plan or apply configured wiki-structure migration." },
  { name: "db-health", group: "Maintain the wiki", usage: "db-health <workspace> [--notice]", summary: "Inspect derived database integrity and storage." },
  { name: "daemon-sync", group: "Maintain the wiki", usage: "daemon-sync", summary: "Restart the capture daemon iff it predates the code on disk (close-out hygiene; one line, always exit 0)." },
  { name: "compact", group: "Maintain the wiki", usage: "compact <workspace> [--commit]", summary: "Plan or apply eligible derived-database compaction." },
  { name: "wiki-clean", group: "Maintain the wiki", usage: "wiki-clean <workspace> [--date YYYY-MM-DD] [--commit]", summary: "Plan or apply deterministic wiki cleanup." },
  { name: "wiki-clean-apply", group: "Maintain the wiki", usage: "wiki-clean-apply <workspace> --review FILE --commit", summary: "Apply accepted ambiguous cleanup candidates." },

  { name: "bench", group: "Evaluate changes", usage: "bench <workspace> [--tune-only|--sealed] [--transcript FILE] [--limit N] [--downstream-read]", summary: "Run the deterministic retrieval benchmark." },
  { name: "bench-scale", group: "Evaluate changes", usage: "bench-scale [--repeats N]", summary: "Run generated 10/100/1000-page correctness tiers." },
  { name: "bench-capture", group: "Evaluate changes", usage: "bench-capture [--repeats N] [--sessions N,N,...]", summary: "Measure Claude/Codex/OpenCode discovery and revision-gate scale." },
  { name: "downstream-read", group: "Evaluate changes", usage: "downstream-read [workspace] [--transcript FILE] [--limit N] [--refresh-affinity]", summary: "Measure whether injected pointers were opened later." },
  { name: "compare-arm", group: "Evaluate changes", usage: "compare-arm <repo-template> --corpus DIR --label NAME [--keep] [--topic] [--write-model MODEL] [--verify-model MODEL]", summary: "Build and score one frozen-corpus comparison arm." },
  { name: "compare-verdict", group: "Evaluate changes", usage: "compare-verdict <current.json> <challenger.json>", summary: "Judge two compatible arm reports with regression gates." },

  { name: "quiz-status", group: "Human memory quiz", usage: "quiz-status <workspace> [--date YYYY-MM-DD]", summary: "Show due reviews and new quiz candidates." },
  { name: "quiz-next", group: "Human memory quiz", usage: "quiz-next <workspace> [--limit N] [--date YYYY-MM-DD]", summary: "Select the next bounded set of quiz source pages." },
  { name: "quiz-record", group: "Human memory quiz", usage: "quiz-record <workspace> --page PATH --result correct|wrong|skip [--question TEXT] [--date YYYY-MM-DD]", summary: "Record one result and advance the forgetting curve." },
] as const satisfies readonly CommandSpec[];

export type CommandName = (typeof COMMANDS)[number]["name"];

export function commandSpec(name: string): CommandSpec | undefined {
  return COMMANDS.find((command) => command.name === name);
}

/**
 * Closest command names for a typo, cheapest-first. The error path deliberately does NOT print the
 * full catalog: in an agent session every mistyped command would land ~5.7KB of help in the
 * conversation and stay there for the rest of it — measured, that is the entire root help per typo,
 * for a reader who needed one line. A human who wants the catalog asks for it with `--help`.
 */
export function suggestCommands(input: string, limit = 3): string[] {
  // An agent shell can hand the whole command line over as ONE argument (no word splitting) —
  // "overview /repo --check" arrives as a single unknown command. Match on its first word.
  const word = input.trim().split(/\s+/)[0] ?? "";
  if (!word) return [];
  const distance = (a: string, b: string): number => {
    if (Math.abs(a.length - b.length) > 3) return 99;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const row = [i];
      for (let j = 1; j <= b.length; j += 1) {
        row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
      }
      prev = row;
    }
    return prev[b.length]!;
  };
  return COMMANDS.map((command) => ({
    name: command.name,
    rank: command.name.startsWith(word) || word.startsWith(command.name) ? 0 : distance(word, command.name),
  }))
    .filter((entry) => entry.rank <= 2)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((entry) => entry.name);
}

export function renderRootHelp(version: string): string {
  const lines = [
    `llmwiki ${version} — local-first project wiki`,
    "",
    "usage: llmwiki <command> [options]",
    "  llmwiki <command> --help",
    "",
    "Get started:",
    "  1. From the engine clone: ./setup.sh --harness <claude|codex|opencode>",
    "  2. Enroll one project:   llmwiki init <workspace>",
    "  3. Verify everything:    llmwiki verify <workspace> --harness <harness>",
    "  4. Check enrollment:     llmwiki status <workspace>",
    "  5. Find prior context:   llmwiki search <workspace> <query>",
    "",
    "Commands:",
  ];
  for (const group of COMMAND_GROUPS) {
    lines.push(`  ${group}:`);
    for (const command of COMMANDS.filter((entry) => entry.group === group)) {
      lines.push(`    ${command.name.padEnd(20)} ${command.summary}`);
    }
  }
  // Keep the compact command line for existing doctor checks and lightweight shell consumers.
  lines.push(
    "",
    `commands: ${COMMANDS.map((command) => command.name).join(", ")}`,
    "",
    "Global options:",
    "  --help       Show this help.",
    "  --version    Show the installed engine version.",
    "",
  );
  return lines.join("\n");
}

export function renderCommandHelp(command: CommandSpec): string {
  return [
    "Usage:",
    `  llmwiki ${command.usage}`,
    "",
    command.summary,
    "",
    "Run `llmwiki --help` to browse related commands.",
    "",
  ].join("\n");
}
