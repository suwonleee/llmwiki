// Eligibility for automatically delivering a saved rule. This is a read-time projection,
// never a change to the stored decision or a claim that changed evidence makes it false.
// Unknown evidence is deliberately not equated with either verified or disproven knowledge.
export interface KnowledgeState {
  readonly retired?: boolean;
  readonly cold?: boolean;
  readonly stale?: boolean;
  readonly sourceChanged?: boolean;
  readonly reportedWrong?: boolean;
}

export function canInjectRule(state: KnowledgeState): boolean {
  return !state.retired && !state.cold && !state.stale && !state.sourceChanged && !state.reportedWrong;
}

export function ruleWithheldReason(state: KnowledgeState): string {
  if (state.retired) return "retired";
  if (state.reportedWrong) return "reported wrong; recheck required";
  if (state.sourceChanged) return "source changed; recheck required";
  if (state.stale) return "stale; recheck required";
  if (state.cold) return "cold; read on demand";
  return "";
}
