// Read-only projection of L0's copied rules. The original Markdown remains unchanged.
import { posix } from "node:path";
import { canInjectRule, ruleWithheldReason, type KnowledgeState } from "./knowledge-policy.ts";
import { lookupKey, parseWikiLinks } from "./refs.ts";
import { maskCode } from "./okf.ts";

export type RuleSource = KnowledgeState & { readonly rel: string; readonly title?: string };
const heading = /^##[ \t]+(?:\d+[.)][ \t]+)?(active rules|유효 규칙|有効なルール|有效规则)(?:\b|[ \t(]|$)/i;

/** Withhold the whole rule and its continuation, not just the line containing its link. */
export function projectL0Rules(body: string, sources: readonly RuleSource[], lang: "ko" | "en" = "en"): string {
  const lines = body.split("\n");
  const masked = maskCode(body).split("\n");
  let inRules = false;
  let group: string[] = [];
  const out: string[] = [];
  const flush = () => {
    if (!group.length) return;
    const text = group.join("\n");
    const targets = parseWikiLinks(text, "");
    const problems: string[] = [];
    for (const target of targets) {
      // A code or other non-Markdown file is not part of the wiki-page index. Its source
      // freshness is unknown here; absence from that index must not suppress the rule.
      const extension = posix.extname(target.split("#")[0]!).toLowerCase();
      if (extension && extension !== ".md") continue;
      const key = lookupKey(target.replace(/^docs\/wiki\//, ""));
      let matches = sources.filter((p) => {
        const rel = lookupKey(p.rel);
        return rel === key || rel === `${key}.md`;
      });
      if (!matches.length && !key.includes("/")) {
        matches = sources.filter((p) => lookupKey(posix.basename(p.rel, ".md")) === key.replace(/\.md$/, "") || (p.title && lookupKey(p.title) === key));
      }
      if (matches.length !== 1) problems.push(`${target} (unresolved or ambiguous)`);
      else if (!canInjectRule(matches[0]!)) problems.push(`${matches[0]!.rel} (${ruleWithheldReason(matches[0]!)})`);
    }
    out.push(problems.length ? `- [llmwiki] ${lang === "ko" ? "규칙 주입 보류; 원문 확인" : "Rule withheld; inspect source"}: ${[...new Set(problems)].join(", ")}` : text);
    group = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const visible = masked[i] ?? "";
    if (/^#{1,2}[ \t]/.test(visible)) {
      flush();
      inRules = heading.test(visible);
      out.push(line);
    } else if (inRules) {
      if (/^(?:[-+*]|\d+[.)])[ \t]+/.test(visible) && group.some((s) => s.trim())) flush();
      group.push(line);
    } else out.push(line);
  }
  flush();
  return out.join("\n");
}
