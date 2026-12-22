// The commit memo: one line telling the model to file a short wiki memo with its commit. It arrives
// with the prompt that asks for a commit, or else with the session's first commit command (Claude
// Code's PreToolUse hook), and not in the session-start rules, because a rule read once at the start
// no longer acted by commit time (measured 2026-12-22: one harness wrote no memo, another ran the
// whole save procedure for one).
//
// Deterministic, like the save hint it shares its session state with. Korean and English prompts are
// recognised; a request in any other language is served by the commit command.
import { spawnSync } from "node:child_process";
import { commitMemoTargets, getConfig, isRepoKorean, type CommitMemoTargets, type WikiConfig } from "./config.ts";
import { readRepoDirChecked, readRepoFile, repoDirExists } from "./repo-write.ts";
import { claimCommitMemo, observeSaveNudge, recordWikiBan, SAVE_COMMAND, saveNudgeEnabled } from "./save-nudge.ts";

// ---- is this prompt asking for a commit? ----------------------------------------------------
//
// Judged one mention at a time, by the words around it: a thing being talked about ("커밋 메시지",
// "the last commit") or a commit already made says nothing, a refusal withdraws, and an action
// asks. The last verdict stands. When in doubt it asks: the note is conditional, so a needless one
// costs a few hundred bytes, while a missed one loses the memo.

const KO_NOUN = /^ ?(?:들|된|되|돼|됐|했(?!으면 ?[좋하])|하(?:는(?! ?[것거]까지)|던|기)|할(?! ?(?:때마다|래|것))|한(?! ?(?:뒤|다음|후|번|다))|메[시세]지|해[시쉬]|로그|이력|내[역용]|기록|목록|규칙|양식|제목|번호|작성자|키|훅|명|이름|방법|상태|순서|날짜|링크|템플릿|그래프|단위|가능|취소|확인|요약|설명|분석|리뷰|중(?!간)|전(?![체부])|SHA|[0-9a-f]{6})/i;
/** `커밋하지 마`, `커밋·푸시 금지`, `커밋은 내가 할게`: directly or through a list. */
const KO_REFUSE = /^(?:[을를도만은는이] ?|(?: ?[·/&] ?|이나 )[^ .,·/&?!]+ ?){0,4} ?(?:하지 ?[마말않]|하면 안|해 ?주지|안 ?[하할해]|금지|없[이음습]|말고|빼고|대신|나중|취소|보류|미[루뤄]|[내제]가 ?(?:직접 )?[하할])/;
/** The message itself is what is asked for: `커밋 메시지만 …`, `커밋 메시지 만들어줘`. */
const KO_MESSAGE = /^ ?메[시세]지(?:만|[를을은는도]? ?(?:만들어|작성해?|추천해?|제안해?|써|생성해?|다듬어|고쳐|수정해?|번역해?|뽑아) ?[줘주봐달])/;
const KO_GIVE = "(?:줘(?![서야])|주(?!지)|줄|둬|두|놔|놓(?![은았])|봐|볼|버려|라(?!고))";
const KO_PUBLISH = "(?:푸시|푸쉬|push|pr|mr|머지|병합|배포|태그)(?:까지만?|[도는은])?";
/** `커밋하고 …`, `커밋 후 …` — unless what follows tells it as done ("커밋 후 푸시했나"). */
const KO_THEN = "(?:하[고구](?!자)|(?:찍|남기|올리|넣|만들)고|해서|하면서|한 ?(?:뒤|다음|후)|후|까지|할 ?때마다|안 ?[했됐]으면)(?![^,.?!]{0,16}(?:했|됐|된(?!다)|완료[한했된]|생긴|있[나을]|이상|에러|오류|[가-힣]는 ?(?:방?법|절차|과정)))";
/** An object that leaves the rest of the request standing: `lock 파일은 커밋하지 마`, `… commit config/local.json`. */
const KO_PART = /(?:파일|폴더|디렉터리|코드|문서|테스트|설정|로그|[\w-]*[./][\w./-]+)(?:[은는을를도만])? $/;
const EN_PART = /^ (?:(?:the|your|my|any|this|that|these|those) )?(?:[\w-]+ )?(?:[\w-]*files?|folders?|director(?:y|ies)|docs?|tests?|secrets?|logs?|[\w-]*[./][\w./-]+)\b/i;
/** Words that turn a later mention into an explanation, which never undoes a refusal. */
const EXPLAINS = /방법|절차|과정|설명|뜻|의미|이유|차이|어떻게|\b(?:explain|describe|show|tell|what|how|why|mean|difference)\b/i;
/** `커밋해줘`, `커밋 추가해줄래`, `커밋하면 돼` — not when the ending turns it into a question. */
const KO_DO = `(?:(?:진행|처리|실행|완료|추가|포함|마무리)? ?(?:해 ?${KO_GIVE}|해요?(?![가-힣?]| ?[둔놓놨뒀]))|(?:해도|하면|해야) ?(?:되지|[돼된됩좋해]|괜찮|[될할] ?[것듯])(?![^.]{0,6}\\?)|했으면 ?[좋하]|하자|가자|하[세시십]|할래|할 ?것(?= ?(?:$|[.,]))|하는 ?[것거]까지|하도록 ?[하해]|한다(?![는고면])|진행(?! ?(?:중|상황|했|됐|된))|부탁|(?:추가|완료) ?하|허용|전담|맡아|바랍|요망|요청 ?드|ㄱ|고고|(?:남겨|올려|만들어|넣어|찍어|날려|쳐|시켜) ?${KO_GIVE})`;
const KO_ASK = new RegExp(
  `^(?:[을를도만은에]|으로|까지|부터|이?라도|이나|이?랑)? ?(?:${KO_THEN}|[,/·&+> -]*(?:(?!하지|말고|금지|없|안 )[^ .,?!]+ ){0,3}(?:${KO_DO}|(?=하|찍|남|올|넣|만)${KO_THEN}|${KO_PUBLISH} ?(?:${KO_DO}|$|[.!~])))` +
  "|^ ?(?:메[시세]지|규칙|양식|컨벤션)[^.?!]{0,8}(?:맞춰|지켜|따라)서?(?=[ .,]|$)", "i"); // `커밋 규칙 지켜서 올려줘`
/** The bare noun closing an instruction: `버그 고치고 커밋`, `단계마다 로컬 커밋, …`. */
const koLastStep = (before: string, after: string) =>
  /(?:^|(?:[고면후뒤음서]|로컬|일단|먼저|이제|바로|그럼|다시|응|좋아|오케이|ㅇㅋ) )$/.test(before) &&
  /^[만도]?(?: 같이| 좀요?)? ?(?:$|[.!~…])/.test(after) || (/[고면서] $|로컬 $/.test(before) && /^ ?,/.test(after));

/** Asked about rather than asked for, unless the commit is the next step: `Explain it and commit`. */
const EN_EXPLAIN = /(?:^|[,;:] )(?:(?:can|could|would|will) you )?(?:please )?(?:explain|describe|show|tell|summari[sz]e|list|compare)\b(?!.*(?:\b(?:and|then)|[,;]) (?:(?:make|create|do|add) (?:an?|one|the) )?$)/i;
const EN_QUESTION = /^(?:what|why|how|which|who|where|does|did|is|are|was|were|should|do (?:i|we|you)|when (?:do|does|did|should))\b/i;
const EN_NOUN_BEFORE = /(?:\b(?:the|an?|last|latest|first|previous|this|that|each|every|of|in|merge|squash|we|i|they|users?|how to|(?:when|before|if|after|until|how) you(?: can)?|\d+) |(?<!push)\/)$/i;
const EN_MAKE = /\b(?:make|create|do|add) (?:an?|one|the)(?: \w+)? $/i;
const EN_NOUN_AFTER = /^[ -]?(?:messages?|hash|hooks?|id|sha|log|history|author|conventions?|style|format|template|graph|flow|count|rules?|button|is|was|will|broke|fail(?:s|ed)|\w*\d\w{4,})\b|^\/(?!push\b(?!\.\w|.*(?:금지|지 ?[마말]|말고|없이|[내제]가 )))/i;
const EN_REFUSED = /\b(?:do not|don['’]?t|never|not|no|avoid|without|instead of|skip|cancel|hold off)\b(?! (?:forget|hesitate))[^,;:]*$/i;
/** `do not edit, commit, or push`: a refusal that reaches the commit over a comma, in a list. */
const EN_REFUSED_LIST = /\b(?:do not|don['’]?t|never|avoid|without)\b(?! (?:forget|hesitate|worry))[^;:]*, (?:(?:or|nor) )?$/i;
const enInList = (before: string, after: string) =>
  EN_REFUSED_LIST.test(before) && (/ n?or $/i.test(before) || /^(?:,[^,.;:?!]{1,30}){0,8},? n?or\b/i.test(after));

/** true = asks, false = withdraws, undefined = says nothing about it. */
function verdict(before: string, word: string, after: string): boolean | undefined {
  if (word === "커밋") {
    if (KO_REFUSE.test(after)) return KO_PART.test(before) ? undefined : false;
    if (before.endsWith("미")) return undefined;
    const action = !KO_NOUN.test(after) || (/^ ?(?:메[시세]지|규칙|양식)/.test(after) && !KO_MESSAGE.test(after));
    return (action && KO_ASK.test(after)) || koLastStep(before, after) || undefined;
  }
  // what "but" or "and only" turns to is no longer refused
  const own = before.replace(/^.* (?:but |and (?=(?:only|just) $))/i, "");
  if (EN_REFUSED.test(own) || enInList(own, after)) return EN_PART.test(after) ? undefined : false;
  if (/ting$/i.test(word) || EN_QUESTION.test(before) || EN_EXPLAIN.test(before) || EN_NOUN_AFTER.test(after)) return undefined;
  return !EN_NOUN_BEFORE.test(before) || EN_MAKE.test(before) || undefined;
}

/** `opencode run` sends the whole message inside one pair of quotes: said, not quoted. */
const unwrapped = (prompt: string) => {
  const whole = /^\s*"((?:[^"\\]|\\[\s\S])*)"\s*$/.exec(prompt)?.[1];
  return whole === undefined ? prompt : whole.replaceAll('\\"', '"');
};

/** Does the user ask for a commit in this prompt? Quoted and code text is mentioned, not asked. */
export function isCommitRequest(raw: string): boolean {
  const prompt = unwrapped(raw);
  if (!/커밋|commit/i.test(prompt)) return false;
  const command = /^\s*[/$](?:[\w-]+:)*commit(?:-push[\w-]*)?(?=\s|$)/i;
  const text = prompt
    .replace(command, "\n")
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/`[^`\n]*`/g, "¤")
    .replace(/"[^"\n]{1,200}"|“[^”\n]{1,200}”|「[^」\n]{1,200}」|(?<![^\s(])'[^'\n]{1,200}'(?!\w)/g, "¤")
    .replace(/(?<![\w-])--?commit\b/gi, "¤") // a command's option: `okf --commit`
    .replace(/[^\S\n]+/g, " ") // single spaces from here on, so no pattern can backtrack over a run
    .replace(/\b(?:git )?commit(?= ?[가-힣])/gi, "커밋");
  let asks: boolean | undefined = command.test(prompt) || undefined;
  for (const sentence of text.split(/(?<=[.!?。！？]) |\n+/))
    for (const m of sentence.trim().matchAll(/커밋|\bcommit(?:ting)?\b/gi)) {
      const end = m.index + m[0].length;
      // a bounded window on each side keeps one very long sentence linear
      const before = m.input.slice(Math.max(0, m.index - 120), m.index), after = m.input.slice(end, end + 60);
      const next = verdict(before, m[0], after);
      if (next !== undefined && !(asks === false && next && EXPLAINS.test(`${before} ${after}`))) asks = next;
    }
  return asks ?? false;
}

/** Does the user rule out wiki edits here? Then a commit carries no memo, and no save is suggested. */
export function forbidsWiki(prompt: string): boolean {
  // "don't forget the wiki" asks for it
  const text = prompt
    .replace(/(?:잊|잊어버리|까먹|빼먹|빼놓|빠[뜨트]리|놓치|(?:누락|생략)하)지 ?[마말][가-힣]*/g, "")
    .replace(/\b(?:do not|don['’]?t|never) (?:forget|skip|miss|omit|leave out)\b/gi, "");
  return /(?:위키|wiki)(?:(?!푸시|푸쉬|push|배포|머지|[.?!] )[^\n]){0,20}?(?:지 ?[마말]|(?:수정|변경|작성|갱신|건드리|손대|고치|쓰|남기)(?:하)?지 ?않|말고|빼고|제외|금지|없이|면 ?안|안 ?[해할]|(?:그대로|그냥) ?[둬두놔])/i.test(text) ||
    /\b(?:do not|don['’]?t|never|without|not|except|exclud\w+)\b(?:(?![.?!] )[^\n]){0,40}\bwiki\b/i.test(text) ||
    /\bleave (?:out (?:(?:the|our|any|a) )?(?:docs\/)?wiki\b|(?:(?:the|our) )?(?:docs\/)?wiki\b(?! (?:memo|note|page|entry)))/i.test(text) ||
    /\bno (?:wiki (?:changes?|edits?|updates?|memos?|notes?)|(?:changes?|edits?|updates?) (?:to|in|on) (?:the |our )?(?:docs\/)?wiki)\b|\bwiki (?:alone|untouched|unchanged|as is)\b/i.test(text);
}

// ---- the note -------------------------------------------------------------------------------

// Both notes repeat the conditions the prompt was judged by: patterns miss, and the agent can tell.
// "Only certain files" is spelled out because "named the files to commit" was read as "mentioned a
// file": in 6 of 6 runs one agent wrote no memo for "add a line to .gitignore and commit".
function fullNote(targets: CommitMemoTargets, ko: boolean, l0: string, done = false): string {
  const { decision, lesson } = targets;
  const dirs = [...new Set([decision, lesson])].filter((d) => d !== undefined).map((d) => `docs/wiki/${d}`);
  if (ko) {
    const what = decision && lesson ? "새로 정한 규칙, 이유 있는 선택, 다시 겪으면 안 되는 실패가"
      : decision ? "새로 정한 규칙이나 이유 있는 선택이" : "다시 겪으면 안 되는 실패가";
    const revise = decision ? `그 페이지를 고치고(\`rule:\`과 ${l0}의 같은 규칙도), 뒤집힌 결정은 이전 내용과 바꾼 이유를 한 줄로 남겨라` : "그 페이지를 고쳐라";
    return `[llmwiki 커밋 메모] ${done ? "방금 커밋한 작업에" : "이 세션에서 커밋할 때만:"} ${what} 있으면 ${dirs.join(" 또는 ")}에 10줄 이내로 적어 ${done ? "이어서 커밋하라" : "같은 커밋에 넣어라"}. \`# 제목\`과 본문만 쓰고 다른 위키 절차는 밟지 마라. 파일 이름에 결론을 쓴다. 같은 주제의 페이지가 있으면 새로 만들지 말고 ${revise}. 특정 파일만 커밋하라고 했거나 위키 수정을 막았거나 남길 것이 없으면 쓰지 마라.${done ? " 이 세션의 다음 커밋부터는 메모를 같은 커밋에 넣어라." : ""}`;
  }
  const what = decision && lesson ? "set a new rule, made a reasoned choice, or hit a failure not to repeat"
    : decision ? "set a new rule or made a reasoned choice" : "hit a failure not to repeat";
  const revise = decision ? ` (and the same rule in its \`rule:\` or ${l0}), keeping one line on what an overturned decision was and why it changed` : "";
  return `[llmwiki commit memo] ${done ? "If the work just committed" : "Only when you commit in this session: if the work"} ${what}, write it in ${dirs.join(" or ")} in 10 lines or fewer${done ? " and commit it next" : ", in the same commit"}. A \`# title\` and body are enough; no other wiki procedure. Use the conclusion as the file name. If a page on the same topic exists, edit that page instead of adding a new one${revise}. If the user said to commit only certain files or ruled out wiki edits, or nothing is worth keeping, write nothing.${done ? " From this session's next commit on, put the memo in the same commit." : ""}`;
}
const shortNote = (ko: boolean) => ko
  ? "[llmwiki 커밋 메모] 커밋에 남길 게 있으면 앞 안내대로 적어라. 특정 파일만 커밋하라고 했거나 위키 수정을 막았으면 쓰지 마라."
  : "[llmwiki commit memo] If this commit has anything worth keeping, add a memo as noted earlier, but not if they said to commit only certain files or ruled out wiki edits.";

/** Which of these folders this repository's commits can take a new file from. A wiki git ignores was
 *  kept out on purpose, and "include it in the commit" gets past that: one agent force-added the
 *  ignored page in 3 of 3 runs. A wiki that is its own repository is not in this one's commits
 *  either, and no answer from git is not a yes. */
function committable(repo: string, dirs: readonly string[]): string[] {
  if (!dirs.length || repoDirExists(repo, "docs/wiki/.git") || readRepoFile(repo, "docs/wiki/.git") !== null) return [];
  const pages = dirs.map((dir) => `docs/wiki/${dir}/memo.md`);
  const r = spawnSync("git", ["-C", repo, "check-ignore", "--stdin", "-z"], { input: pages.join("\0") + "\0", encoding: "utf8", timeout: 5_000 });
  if (r.status !== 0 && r.status !== 1) return [];
  const ignored = new Set(r.stdout.split("\0"));
  return dirs.filter((_, i) => !ignored.has(pages[i]!));
}

/** The folders an agent may be sent to in THIS repository. A link can lead out of it, so a linked
 *  folder is no target; one that does not exist yet is made by the first memo. */
export function memoTargets(repo: string): CommitMemoTargets {
  if (!repoDirExists(repo, "docs/wiki")) return {};
  const targets = Object.entries(commitMemoTargets(getConfig(repo)))
    .filter(([, dir]) => repoDirExists(repo, `docs/wiki/${dir}`) || readRepoDirChecked(repo, `docs/wiki/${dir}`).status === "absent");
  const open = committable(repo, targets.map(([, dir]) => dir));
  return Object.fromEntries(targets.filter(([, dir]) => open.includes(dir)));
}

/** The commit memo's line in a turn's context, or "": what a harness that rebuilds its context for
 *  every model request must repeat until the turn ends, because the commit comes last. */
export const commitMemoLine = (turn: string): string => /^\[llmwiki (?:커밋 메모|commit memo)\].*$/m.exec(turn)?.[0] ?? "";

/**
 * The one engine note a turn may carry beside its wiki excerpts: the commit memo when the prompt
 * asks for a commit, else the save hint. `LLMWIKI_SAVE_NUDGE=off` silences both. `forgets`: this
 * harness drops a turn's context when the turn ends, so a short note would point at nothing.
 */
export function turnNote(repo: string, prompt: string, session: string, forgets = false): string {
  if (forbidsWiki(prompt)) {
    if (saveNudgeEnabled() && session.trim()) recordWikiBan(repo, session); // outlives this turn: the commit may come later
    return "";
  }
  const ko = isRepoKorean(repo);
  // a save command brings its own, fuller procedure
  if (saveNudgeEnabled() && !SAVE_COMMAND.test(prompt) && isCommitRequest(prompt)) {
    const targets = memoTargets(repo);
    if ((targets.decision ?? targets.lesson) !== undefined)
      return claimCommitMemo(repo, session, JSON.stringify(targets)) || forgets ? fullNote(targets, ko, getConfig(repo).files.l0) : shortNote(ko);
  }
  // The hint speaks of "a meaningful decision", so a memo is only enough where decisions have a folder.
  return observeSaveNudge(repo, prompt, session, { ko, commitMemo: () => memoTargets(repo).decision !== undefined });
}

/**
 * The note for a commit no prompt asked for, or "". Most are of that kind: of 388 turns in which an
 * agent committed (14 days of one person's sessions), 54 asked for it. It arrives with the commit's
 * result and asks for a follow-up commit. Holding the commit until the memo was written put both in
 * one commit, but 22% of real commit commands also write files, and a held command loses that too:
 * in 2 of 23 trials the agent then committed the memo alone and reported the code as changed.
 */
export function unaskedCommitNote(repo: string, session: string, command: string): string {
  if (!saveNudgeEnabled() || !session.trim()) return "";
  const targets = memoTargets(repo);
  if ((targets.decision ?? targets.lesson) === undefined) return "";
  // This commit brings a wiki page already (exit 1 = staged): nothing to say about it.
  if (/docs[\\/]wiki[\\/]/.test(command)) return "";
  if (spawnSync("git", ["-C", repo, "diff", "--cached", "--quiet", "--", "docs/wiki"], { timeout: 5_000 }).status !== 0) return "";
  return claimCommitMemo(repo, session, JSON.stringify(targets), false) ? fullNote(targets, isRepoKorean(repo), getConfig(repo).files.l0, true) : "";
}

// ---- the memo as lint sees it ---------------------------------------------------------------

const SHORT_MEMO_LINES = 15;

/** A page written the way the note asks: a title and body in a memo folder, no frontmatter, short. */
export function isShortMemo(relativePath: string, content: string, cfg: WikiConfig): boolean {
  const { decision, lesson } = commitMemoTargets(cfg);
  if (![decision, lesson].some((d) => d !== undefined && relativePath.startsWith(`docs/wiki/${d}/`))) return false;
  const lines = content.replace(/^\uFEFF/, "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const [title = "", ...body] = lines;
  // Anything else without frontmatter is a broken page: a stub, a merge left half done, or a YAML
  // block that was opened (before or right under the title) and is not where it can be read.
  return /^# \S/.test(title) && body[0] !== "---" && body.some((l) => !/^#+ /.test(l)) &&
    lines.length <= SHORT_MEMO_LINES && !lines.some((l) => /^(?:<{7}|={7}|>{7})(?: |$)/.test(l));
}
