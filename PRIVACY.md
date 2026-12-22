# llmwiki privacy policy

Effective date: October 31, 2026

llmwiki is a local-first, open-source project wiki. It has no hosted service, account system,
telemetry, advertising, or analytics. The plugin makes no network requests.

## Data processed

- Wiki Markdown from the repository you explicitly enroll.
- Local derived state: the search index, capture queue, emitted page paths and content hashes,
  a bounded Git commit-message cache, and explicit page-use feedback and recheck receipts.
- Automatic retrieval reads local wiki pages, and commit messages if you turn that channel on or
  a question names something the wiki does not. A bounded search of tracked
  files at HEAD can check whether a named subject appears. Private temporary files cache parsed
  wiki pages and retain only prompt hashes and flags for a once-per-session save hint and memo note.
- Before an edit or a shell command, a hook looks at the file path or the command text to match path
  rules and to notice a commit. It keeps hashes and flags, not the text.
- The incremental, task-relevant portion of session transcripts only when you invoke `wiki-save`
  or `wiki-deep`. Automatic hooks inspect transcript modification times, not transcript content,
  with one exception: while the wiki has too little text to tell its language and none is
  configured, a hook opens up to three captured transcripts and uses your own latest messages to
  choose that language. It does so on your machine and stores or shows nothing from them.
  Transcript material is credential-screened before it is printed back into model context, and
  secret-only fragments are omitted. Screened user/assistant utterances are cached in local
  `capture.db` as a snapshot for sequential reading and consistent retries.

llmwiki does not request payment data, health data, government identifiers, credentials, or
authentication secrets. If credential-shaped material already exists in a local transcript, the
engine replaces it before the extract reaches model context, and a save or deep pass checks the
wiki content it generated again. Your agent writes a commit memo directly, without that check:
review it in the diff, or run `llmwiki index <repo>` and then `llmwiki lint <repo>`, which reports
credential-shaped text in any indexed page. You remain responsible for reviewing content before publishing a wiki.

## Purpose

The data is processed only to build, search, inject, quiz, diagnose, and maintain the project wiki
you requested. Repositories are opt-in; unenrolled repositories receive no injected output.

## Recipients and transfers

There are no llmwiki-operated recipients and no llmwiki-operated external transfers. Processing
happens on your machine. If you commit or push `docs/wiki`, your chosen Git host and collaborators
receive those Markdown files under the permissions and terms you configure with that service.

## Retention

Wiki Markdown remains in your repository until you edit or delete it. Derived state remains in the
platform state directory, normally `~/.local/share/llmwiki`, until you delete it. llmwiki does not
retain a server-side copy because it operates no server.

Transcript snapshots are cleared on completion, skipping, queue deletion, path relocation, or
retention tombstones. An unfinished snapshot can remain until its queue receipt is cleared or
local state is removed. OpenCode transcript exports are separately deleted after 30 days.

## Your controls

You choose which repositories to enroll, when transcript content may be read by invoking a save or
deep-pass skill (the language check above aside; a configured `[wiki] lang` turns it off), whether wiki Markdown is committed, and when to disable or uninstall llmwiki. Run
`llmwiki disable <repo>` to revoke enrollment. Wiki knowledge is created, changed or deleted only
in a commit or when you ask for a save; a save hint is not authorization. A commit your agent
makes, whether you asked for it or not, may bring one memo of 10 lines or fewer, written without
reading transcripts and visible in the diff; none is asked for where git ignores the wiki.
Uninstalling the plugin leaves your Markdown intact; delete the llmwiki state directory if you also
want to remove derived local state.

Use `LLMWIKI_TURN_ABSENT=off`, `LLMWIKI_PAGE_CACHE=off`, or
`LLMWIKI_SAVE_NUDGE=off` to disable the corresponding retrieval channel, parsing cache, or the save
hint and commit-memo note.
Feedback is collected only during explicit close-out. Missing or unknown feedback is neutral.

## Contact

For privacy questions, open a GitHub issue without including private data:
https://github.com/suwonleee/llmwiki/issues
