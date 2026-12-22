# Agent guide: use the wiki without the engine

[English](#english) · [한국어](#한국어)

## English

A project's wiki is the `docs/wiki/` folder in its repository. This block lets any coding agent read it and add to it without the llmwiki engine: no install, hooks or daemon.

1. Paste the block below into `AGENTS.md` at the repository root. Codex reads that file.
2. Put this one line in `CLAUDE.md` at the repository root. Claude Code reads that file, and the line imports `AGENTS.md`.

```text
@AGENTS.md
```

3. Commit both files. Everyone who works in the repository then follows the same rules.

Use this block where `docs/wiki/` is committed; if git ignores that folder, leave out the commit bullet. The memo is part of a commit, so you review it in the diff like code. If your wiki uses other folder names, or someone must approve one of these folders first, change the paths in the block. If the engine is also installed, it gives the agent the same rule when you ask for a commit in Korean or English and, in Claude Code on macOS and Linux, at the first commit the agent makes on its own.

```markdown
## Project knowledge (docs/wiki)

This repository's decisions, reasons and past failures live in `docs/wiki/`. People and agents write it together.

- **Before working:** for any request about this project (question, analysis or change), search the wiki titles for its topic words and their synonyms (e.g. `ls -d docs/wiki/*/* | grep -iE 'payment|billing'`) and read only the 1-3 pages that fit. The topic is what the request is about, not how it is phrased. Do not full-text search the whole wiki. If the request conflicts with a past decision or incident, say what it was, why, and whether it still holds at the start of your answer.
- **When you commit, asked to or not:** if this work set a new rule, made a choice with a reason, or hit a failure that must not happen again, write it in `docs/wiki/3_decision/` or `docs/wiki/4_insight/` in 10 lines or fewer and include it in the same commit. Put the conclusion in the file name. If a page on the same topic exists, edit that page instead of adding a new one; for an overturned decision, keep one line with the old decision and why it changed. If the user said to commit only certain files, or nothing is worth keeping, write nothing.
- Do not reread the conversation or files in order to save. Write only what you already know. Never force-add a file git ignores.
```

## 한국어

프로젝트 위키의 본체는 저장소 안의 `docs/wiki/` 폴더입니다. 아래 블록을 넣으면 엔진 없이 어떤 코딩 에이전트든 위키를 읽고 쓸 수 있습니다. 설치, 훅, 데몬이 모두 필요 없습니다.

1. 저장소 루트의 `AGENTS.md`에 아래 블록을 붙여 넣습니다. Codex가 이 파일을 읽습니다.
2. 저장소 루트의 `CLAUDE.md`에 `@AGENTS.md` 한 줄을 둡니다. Claude Code는 `CLAUDE.md`를 읽고, 이 줄을 통해 `AGENTS.md`를 불러옵니다.
3. 두 파일을 커밋합니다. 이 저장소에서 작업하는 사람 모두에게 같은 규칙이 적용됩니다.

`docs/wiki/`를 커밋하는 저장소에서 쓰세요. Git이 이 폴더를 무시한다면 커밋 항목은 빼고 붙여 넣으세요. 메모는 커밋에 들어가므로 코드처럼 diff에서 확인하면 됩니다. 위키 폴더 이름이 다르거나 사람이 먼저 승인해야 하는 폴더가 있으면 블록 안의 경로를 바꾸세요. 엔진도 설치했다면 한국어나 영어로 커밋을 요청할 때, 그리고 macOS와 Linux의 Claude Code에서는 에이전트가 알아서 한 첫 커밋 때에도 같은 규칙이 전달됩니다.

```markdown
## 프로젝트 지식 (docs/wiki)

이 저장소의 결정, 이유, 실패 사례는 `docs/wiki/`에 있다. 사람과 에이전트가 함께 쓴다.

- **작업 전:** 이 프로젝트에 관한 요청이면(질문, 분석, 변경 모두) 그 주제어와 동의어로 위키 제목을 찾고(예: `ls -d docs/wiki/*/* | grep -iE '결제|payment'`) 주제에 맞는 페이지 1~3개만 읽는다. 말투가 아니라 다루는 대상이 주제어다. 위키 전체를 본문 검색하지 않는다. 요청이 과거 결정이나 사고와 어긋나면 그 내용과 이유, 지금도 유효한지를 답의 첫 부분에 알린다.
- **커밋할 때(요청받지 않은 커밋도):** 이번 작업에서 새로 정한 규칙, 이유가 있는 선택, 다시 겪으면 안 되는 실패가 있을 때 `docs/wiki/3_decision/` 또는 `docs/wiki/4_insight/`에 10줄 이내로 적어 같은 커밋에 넣는다. 파일 이름에 결론을 쓴다. 같은 주제의 페이지가 있으면 새로 만들지 말고 그 페이지를 고치고, 뒤집힌 결정은 이전 내용과 바꾼 이유를 한 줄로 남긴다. 특정 파일만 커밋하라고 했거나 남길 것이 없으면 쓰지 않는다.
- 저장하려고 대화나 파일을 다시 읽지 않는다. 지금 알고 있는 내용만 적는다. Git이 무시하는 파일은 강제로 추가하지 않는다.
```
