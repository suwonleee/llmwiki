# cli — what the close-out engine calls do

Reference for the commands `/wiki-save` and `/wiki-deep` run. `llmwiki` here means the engine invocation your skill resolved.

- `llmwiki update-status <repo>` — list unprocessed transcripts (only those with tail after the watermark).
- `llmwiki update-next <repo> <transcript> [--page N]` — read the unprocessed user/assistant text in pages of 20 whole utterances, with no character limit and without the old per-turn 700-character cap or short-conclusion filter. Long utterances are never split across pages. The screened snapshot is cached locally; subsequent pages do not reparse the transcript. First line: `cwd/session/page/new_offset/end_offset`. Follow the printed continuation in order; page retries are allowed, jumping ahead is refused. `new_offset=withheld` cannot close a filed session; only the final page issues the completion offset. New transcript growth is read after the snapshot is closed. Tool payloads, harness-generated context and secrets retain the existing filters. It also registers the transcript as a citable source.
- `llmwiki update-done <repo> <transcript> <offset>` — advance the watermark (processed). `--skipped` for noise.
- `llmwiki consolidate <repo>` — plain = dry-run: surface this session's topic candidates. `--commit` runs the gated unattended merge (strong-model write → independent verify → grounding → lint); a warm close-out uses the dry-run, then authors/merges the pages itself.
- `llmwiki topics <repo>` — deterministic topic view (pages clustered by shared tag/citation; no LLM, regenerable).
- `llmwiki index <repo>` — incremental index; it rebuilds the refs graph too, and on an OKF wiki regenerates every folder's `index.md`.
- `llmwiki lint <repo> [--path <page>] [--errors-only]` — `--path` scopes lint to one page (write-time validation); `--errors-only` prints errors in full and collapses warnings to per-code counts.
- `llmwiki review <repo> --commit --if-due` — semantic review behind the engine-enforced cadence gate (`LLMWIKI_REVIEW_INTERVAL_DAYS`, default 7; `--force` overrides). The engine stamps a launch marker and reports `prev_launch_incomplete` on its next invocation if a backgrounded run died before committing.
- `llmwiki reconcile <repo> --commit` — advance the capture watermark for sessions a wiki page now cites (a warm close-out doesn't auto-advance it).
- `llmwiki okf <repo> --commit --if-okf` — on an OKF v0.2 wiki, fills missing `sources`/`generated` and re-stamps `generated.at`; a not-yet-converted wiki gets a one-line hint (converting — `llmwiki okf <repo>` dry-run, then `--commit` — is the person's call).
- `llmwiki log-append <repo> <kind> "<title>" ["<detail>"…]` — add one dated `log.md` entry in the log's own format (OKF: dated groups, newest first).
- `llmwiki register-transcript <repo>` — register this session's transcripts as **citable sources**. `update-next` already registers the one it processes; needed only when a page was written outside that flow.
- `llmwiki excerpt <transcript.jsonl> [--kind judgment|fact] [--limit N]` — candidate evidence excerpts (verbatim, capped, secret-screened).
- `llmwiki digest <repo>` — deterministic relational digest (hubs · freshness · 0_review · contributors from git history). No LLM, regenerable.
