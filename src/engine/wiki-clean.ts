import { createHash } from "node:crypto";
import { join, relative, resolve, sep } from "node:path";
import { getConfig } from "./config.ts";
import { today } from "./today.ts";
import { WikiIndex } from "./db.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { classifyTier, type AmbiguousReason, type AutoReason, type ProtectionReason } from "./tiering.ts";
import { ensureRepoDir, readRepoDirChecked, readRepoFile, removeRepoFile, repoFileExists, repoRelative, writeRepoFile } from "./repo-write.ts";
import { isoLocal, renderYaml } from "./okf.ts";
import { domainForType, engineActor } from "./okf-bundle.ts";
import { conflictLines } from "./distill.ts";
import { referenceEdges, type WikiDocument } from "./refs.ts";

type TierAction = "hot" | "warm" | "cold";
type AutomaticCandidate = { readonly id: string; readonly path: string; readonly action: TierAction; readonly reason: AutoReason; readonly pageHash: string; readonly bytes: number };
type AmbiguousCandidate = { readonly id: string; readonly path: string; readonly action: "warm"; readonly reason: AmbiguousReason; readonly pageHash: string };
type ProtectedCandidate = { readonly path: string; readonly reasons: readonly ProtectionReason[] };
type Candidate = AutomaticCandidate | AmbiguousCandidate;

export type WikiCleanPlan = {
  readonly automatic: readonly AutomaticCandidate[];
  readonly ambiguous: readonly AmbiguousCandidate[];
  readonly protected: readonly ProtectedCandidate[];
  readonly projectedSavingsBytes: number;
};

export type WikiCleanCommitResult = WikiCleanPlan & { readonly reviewPath: string | null };
export type WikiCleanApplyResult = { readonly applied: readonly string[] };

export class WikiCleanReviewError extends Error {
  readonly name = "WikiCleanReviewError";
  constructor(readonly kind: "malformed" | "unanswered" | "stale", message: string) {
    super(message);
  }
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function wikiFiles(root: string, relativeDir: string): readonly string[] {
  const files: string[] = [];
  const listing = readRepoDirChecked(root, relativeDir);
  if (listing.status === "absent" && relativeDir === join("docs", "wiki")) return [];
  if (listing.status !== "directory") throw new Error(`unsafe or incomplete wiki snapshot: ${relativeDir}`);
  for (const entry of listing.entries) {
    const path = join(relativeDir, entry.name);
    if (entry.isDirectory) files.push(...wikiFiles(root, path));
    else if (entry.isFile && entry.name.endsWith(".md")) files.push(path);
  }
  return files;
}

function isDirty(root: string, path: string): boolean {
  const result = Bun.spawnSync(["git", "-C", root, "status", "--porcelain", "--", relative(root, path)], { stdout: "pipe", stderr: "ignore" });
  return result.exitCode === 0 && new TextDecoder().decode(result.stdout).trim().length > 0;
}

function candidateId(path: string, action: TierAction, reason: string): string {
  return sha256(`${path}|${action}|${reason}`).slice(0, 12);
}

function tieredContent(content: string, tier: TierAction): string {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  if (lines[0] !== "---") throw new WikiCleanReviewError("malformed", "page has no frontmatter");
  const end = lines.findIndex((line, index) => index > 0 && line === "---");
  if (end < 0) throw new WikiCleanReviewError("malformed", "page frontmatter is not closed");
  const tierLine = lines.findIndex((line, index) => index > 0 && index < end && /^tier:\s*/.test(line));
  if (tierLine >= 0) lines[tierLine] = `tier: ${tier}`;
  else lines.splice(end, 0, `tier: ${tier}`);
  return lines.join(newline);
}

function candidateLine(candidate: AmbiguousCandidate): string {
  return `- candidate: ${candidate.id} | path: ${candidate.path} | hash: ${candidate.pageHash} | action: ${candidate.action} | reason: ${candidate.reason} | risk: reversible-tier-only`;
}

function reviewText(candidates: readonly AmbiguousCandidate[], date: string): string {
  // An OKF Review Item: draft until the human answers; its source is this cleanup pass.
  const frontmatter = renderYaml({
    type: "Review Item",
    title: "Wiki cleanup review",
    description: "Human approval for ambiguous reversible lifecycle tier changes.",
    date,
    tags: ["cleanup", "review", "maintenance"],
    status: "draft",
    kind: "cleanup",
    owner: "human",
    generated: { by: engineActor(), at: isoLocal() },
    sources: [{ resource: "wiki-clean" }],
  });
  return [
    "---",
    frontmatter,
    "---",
    "",
    "# Wiki cleanup review",
    "",
    "Accept only IDs whose proposed tier is appropriate. Rejected IDs stay unchanged.",
    "",
    "## Candidates",
    "",
    ...candidates.map(candidateLine),
    "",
    "## Decision",
    "",
    "A. accepted IDs: (none)",
    "",
  ].join("\n");
}

function ambiguousReason(value: string): AmbiguousReason | null {
  switch (value) {
    case "missing-or-invalid-status":
    case "stale-link-graph":
    case "unsupported-category":
    case "invalid-policy-date":
      return value;
    default:
      return null;
  }
}

function parseReview(content: string): readonly AmbiguousCandidate[] {
  const parsed = parseFrontmatter(content);
  const metadata = parsed.fields;
  // `sources: [{ resource: wiki-clean }]` (OKF) or the legacy `source: wiki-clean`.
  const sources = Array.isArray(parsed.data["sources"]) ? (parsed.data["sources"] as unknown[]) : [];
  const fromCleanup =
    metadata["source"] === "wiki-clean" ||
    sources.some((s) => typeof s === "object" && s !== null && (s as { resource?: unknown }).resource === "wiki-clean");
  if (metadata["kind"] !== "cleanup" || metadata["owner"] === undefined || !fromCleanup) {
    throw new WikiCleanReviewError("malformed", "cleanup review frontmatter is malformed");
  }
  const pattern = /^- candidate: ([0-9a-f]{12}) \| path: (docs\/wiki\/[^|\s]+) \| hash: ([0-9a-f]{64}) \| action: (warm) \| reason: ([a-z-]+) \| risk: reversible-tier-only$/gm;
  const candidates: AmbiguousCandidate[] = [];
  for (const match of content.matchAll(pattern)) {
    const id = match[1];
    const path = match[2];
    const pageHash = match[3];
    const reason = match[5] === undefined ? null : ambiguousReason(match[5]);
    if (
      id === undefined || path === undefined || pageHash === undefined || reason === null || path.split("/").includes("..")
    ) throw new WikiCleanReviewError("malformed", "cleanup review candidates are malformed");
    candidates.push({ id, path, pageHash, action: "warm", reason });
  }
  if (candidates.length === 0 || new Set(candidates.map((candidate) => candidate.id)).size !== candidates.length) {
    throw new WikiCleanReviewError("malformed", "cleanup review candidates are malformed");
  }
  const answer = /^A\. accepted IDs: (.*)$/m.exec(content)?.[1]?.trim();
  if (answer === undefined) throw new WikiCleanReviewError("unanswered", "cleanup review is unanswered");
  if (answer === "(none)") throw new WikiCleanReviewError("unanswered", "cleanup review is unanswered");
  const accepted = answer.split(",").map((id) => id.trim()).filter(Boolean);
  if (accepted.length === 0) throw new WikiCleanReviewError("unanswered", "cleanup review is unanswered");
  const known = new Set(candidates.map((candidate) => candidate.id));
  if (accepted.some((id) => !known.has(id))) throw new WikiCleanReviewError("malformed", "cleanup review names an unknown candidate");
  return candidates.filter((candidate) => accepted.includes(candidate.id));
}

export function planWikiClean(root: string, options: { readonly today?: string } = {}): WikiCleanPlan {
  const cfg = getConfig(root);
  const wiki = join(root, "docs", "wiki");
  const ignored = new Set([cfg.queueDir, cfg.quizDir]);
  const automatic: AutomaticCandidate[] = [];
  const ambiguous: AmbiguousCandidate[] = [];
  const protectedPages: ProtectedCandidate[] = [];
  // Build from the current files, not a potentially stale SQLite graph. An unreadable page
  // makes incoming links unknown, so refuse the plan instead of assuming there are none.
  const snapshot = wikiFiles(root, join("docs", "wiki")).map((discoveredPath) => {
    const pagePath = discoveredPath.replace(/\\/g, "/");
    const content = readRepoFile(root, pagePath);
    if (content === null) throw new Error(`cannot read wiki page for cleanup: ${pagePath}`);
    const metadata = parseFrontmatter(content);
    const document: WikiDocument = { id: pagePath, relative_path: pagePath, filename: pagePath.split("/").pop()!, title: metadata.title };
    const page = {
      path: pagePath, status: metadata.status, tier: metadata.tier, date: metadata.date,
      domain: metadata.domain ?? domainForType(metadata.type, cfg), type: metadata.type,
      supersededBy: typeof metadata.fields["superseded_by"] === "string" ? metadata.fields["superseded_by"] : null,
      hasUnresolvedConflict: conflictLines(content).length > 0,
      dirtyWorktree: isDirty(root, join(root, pagePath)), incomingLinks: { kind: "none" } as const,
    };
    return { pagePath, content, metadata, document, page };
  });
  const docs = snapshot.map((item) => item.document);
  const protectedTargets = new Set<string>();
  for (const item of snapshot) {
    // Generated listings point to every page; they are navigation, not protected knowledge.
    if (["index.md", "cold-index.md"].includes(item.pagePath.split("/").pop()!)) continue;
    const base = classifyTier({ page: item.page, policy: { config: cfg, today: options.today ?? today() } });
    if (base.outcome !== "protected" && !(base.outcome === "auto" && base.tier === "hot")) continue;
    for (const [target, kind] of referenceEdges(item.document, item.content, docs)) {
      if (kind === "links_to") protectedTargets.add(target);
    }
  }
  for (const { pagePath, content, metadata, page } of snapshot) {
    const localPath = relative(join("docs", "wiki"), pagePath).replace(/\\/g, "/");
    // Generated listings (legacy cold-index.md, OKF index.md at any level) are not pages.
    if (localPath === "cold-index.md" || localPath.split("/").pop() === "index.md" || ignored.has(localPath.split("/")[0] ?? "")) continue;
    const result = classifyTier({
      page: { ...page, incomingLinks: protectedTargets.has(pagePath) ? { kind: "protected-or-hot" } : { kind: "none" } },
      policy: { config: cfg, today: options.today ?? today() },
    });
    const pageHash = sha256(content);
    switch (result.outcome) {
      case "protected":
        protectedPages.push({ path: pagePath, reasons: result.reasons });
        break;
      case "auto":
        if (metadata.tier !== result.tier) automatic.push({ id: candidateId(pagePath, result.tier, result.reason), path: pagePath, action: result.tier, reason: result.reason, pageHash, bytes: Buffer.byteLength(content) });
        break;
      case "ambiguous":
        if (metadata.tier !== "warm") ambiguous.push({ id: candidateId(pagePath, "warm", result.reason), path: pagePath, action: "warm", reason: result.reason, pageHash });
        break;
      default:
        throw new Error("unreachable tier result");
    }
  }
  return {
    automatic: automatic.sort((left, right) => left.path.localeCompare(right.path)),
    ambiguous: ambiguous.sort((left, right) => left.path.localeCompare(right.path)),
    protected: protectedPages.sort((left, right) => left.path.localeCompare(right.path)),
    projectedSavingsBytes: automatic.filter((candidate) => candidate.action === "cold").reduce((total, candidate) => total + candidate.bytes, 0),
  };
}

export function commitWikiClean(root: string, options: { readonly today?: string } = {}): WikiCleanCommitResult {
  const plan = planWikiClean(root, options);
  for (const candidate of plan.automatic) {
    // candidate.path is repository-relative and comes from a wiki scan; read and write both go
    // through the boundary, so a symlinked page is skipped rather than followed and rewritten.
    const current = readRepoFile(root, candidate.path);
    if (current === null) continue;
    writeRepoFile(root, candidate.path, tieredContent(current, candidate.action));
  }
  let reviewPath: string | null = null;
  if (plan.ambiguous.length > 0) {
    const reviewRel = join("docs", "wiki", getConfig(root).queueDir, `wiki-clean-${options.today ?? today()}.md`);
    reviewPath = join(root, reviewRel);
    ensureRepoDir(root, join("docs", "wiki", getConfig(root).queueDir));
    if (!repoFileExists(root, reviewRel)) {
      writeRepoFile(root, reviewRel, reviewText(plan.ambiguous, options.today ?? today()));
    }
  }
  new WikiIndex(root).indexAll();
  return { ...plan, reviewPath };
}

// The review file is CONSUMED — read, applied, then unlinked — so it has to belong to the
// repository being cleaned. A path outside it (a mistyped `--review`, or a review handed over
// from elsewhere) is refused before anything is written or deleted. Candidate paths inside the
// review are separately confined to `docs/wiki/` with no `..` segment (see parseReview).
function reviewPathInside(root: string, reviewPath: string): string {
  const repoRoot = resolve(root);
  const resolved = resolve(reviewPath);
  if (resolved !== repoRoot && !resolved.startsWith(repoRoot + sep)) {
    throw new WikiCleanReviewError("malformed", `cleanup review must live inside the repository: ${reviewPath}`);
  }
  return resolved;
}

export function applyWikiCleanReview(root: string, options: { readonly reviewPath: string }): WikiCleanApplyResult {
  const reviewPath = reviewPathInside(root, options.reviewPath);
  const content = readRepoFile(root, repoRelative(root, reviewPath));
  if (content === null) throw new WikiCleanReviewError("malformed", `cleanup review is unreadable: ${options.reviewPath}`);
  const accepted = parseReview(content);
  const bodies = new Map<string, string>();
  for (const candidate of accepted) {
    const body = readRepoFile(root, candidate.path);
    if (body === null || sha256(body) !== candidate.pageHash) {
      throw new WikiCleanReviewError("stale", `cleanup review is stale: ${candidate.path}`);
    }
    bodies.set(candidate.path, body);
  }
  for (const candidate of accepted) {
    writeRepoFile(root, candidate.path, tieredContent(bodies.get(candidate.path)!, candidate.action));
  }
  new WikiIndex(root).indexAll();
  removeRepoFile(root, repoRelative(root, reviewPath)); // consumed through the boundary
  return { applied: accepted.map((candidate) => candidate.id) };
}
