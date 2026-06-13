import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// ---------------------------------------------------------------------------
// Domu Eval Studio — schema
//
// An internal QA tool that scores collections-call transcripts with an
// LLM-as-judge against editable, legible criteria, and validates the judge
// itself against human gold labels.
//
// Design rules (per convex/_generated/ai/guidelines.md):
//  - Child rows (per-criterion scores, deterministic checks, human labels)
//    live in their own tables with a foreign key, never as unbounded arrays.
//  - Every access path is an index, never `.filter()`.
//  - `evidenceQuotes` is a small, author/judge-bounded array (1-5 items), so it
//    is safe to store inline on a criterionScores row.
// ---------------------------------------------------------------------------

export const vCriterionKind = v.union(
  v.literal("binary"), // pass / fail (used for compliance hard-gates)
  v.literal("scale"), // 1-5 quality scale
  v.literal("rubric"), // 0-5 checklist count
);

export const vSource = v.union(
  v.literal("synthetic"),
  v.literal("vapi"),
  v.literal("manual"),
);

export const vEvalStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("completed"),
  v.literal("failed"),
);

export const vOverallVerdict = v.union(
  v.literal("PASS"),
  v.literal("NEEDS_REVIEW"),
  v.literal("FAIL"),
);

// Ground-truth account data, fed ONLY to criteria with needsGroundTruth=true
// (the hallucination judge) so it cannot leak invented "facts" elsewhere.
export const vAccountContext = v.object({
  consumerName: v.optional(v.string()),
  creditor: v.optional(v.string()),
  balance: v.optional(v.number()),
  dueDate: v.optional(v.string()),
  accountLast4: v.optional(v.string()),
  fees: v.optional(v.array(v.string())),
  notes: v.optional(v.string()),
});

export default defineSchema({
  // The call transcript under evaluation.
  transcripts: defineTable({
    title: v.string(),
    source: vSource,
    // Canonical role-tagged text ("Agent: ...\nConsumer: ..."). The UI parses
    // turns from this; we don't store a separate unbounded turns table.
    rawText: v.string(),
    accountContext: v.optional(vAccountContext),
    // ISO 8601 with offset, e.g. "2026-06-13T21:47:00-05:00". Used by the
    // deterministic call-time legality check (8am-9pm local).
    callTimestamp: v.optional(v.string()),
    vapiCallId: v.optional(v.string()), // dedupe webhook deliveries
  })
    .index("by_source", ["source"])
    .index("by_vapiCallId", ["vapiCallId"]),

  // Editable criteria definitions. The judge reads the prompt from here at call
  // time, so a QA reviewer can tweak a criterion in the UI without a deploy.
  criteria: defineTable({
    key: v.string(), // stable id, e.g. "compliance"
    name: v.string(),
    description: v.string(), // legible to a non-author reviewer
    kind: vCriterionKind,
    isGate: v.boolean(), // a failed gate forces the overall verdict to FAIL
    needsGroundTruth: v.boolean(), // inject accountContext into the judge call
    weight: v.number(), // contribution to the 0-100 quality score (0 for gates)
    systemPrompt: v.string(), // the verbatim instruction sent to the judge
    enabled: v.boolean(),
    order: v.number(), // display order
  }).index("by_key", ["key"]),

  // One row per eval run of a transcript.
  evaluations: defineTable({
    transcriptId: v.id("transcripts"),
    status: vEvalStatus,
    judgeModel: v.string(), // e.g. "claude-sonnet-4-5" or "sample (seeded)"
    workflowId: v.optional(v.string()),
    // Populated on completion:
    overallVerdict: v.optional(vOverallVerdict),
    qualityScore: v.optional(v.number()), // 0-100 weighted score
    passedAllGates: v.optional(v.boolean()),
    failedGates: v.optional(v.array(v.string())), // criterion keys
    error: v.optional(v.string()),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
  }).index("by_transcript", ["transcriptId"]),

  // One row per (evaluation, criterion). The judge's structured verdict.
  criterionScores: defineTable({
    evaluationId: v.id("evaluations"),
    transcriptId: v.id("transcripts"), // denormalized for the validation join
    criterionKey: v.string(),
    kind: vCriterionKind,
    isGate: v.boolean(),
    // Normalized 0-1 for aggregation. For binary: 1=pass, 0=fail.
    normalizedScore: v.number(),
    verdict: v.optional(v.union(v.literal("pass"), v.literal("fail"))), // binary only
    rawScore: v.optional(v.number()), // 1-5 (scale) or 0-5 (rubric)
    rationale: v.string(),
    evidenceQuotes: v.array(v.string()),
    confidence: v.number(), // judge self-reported 0-1
    error: v.optional(v.string()),
  })
    .index("by_evaluation", ["evaluationId"])
    .index("by_transcript_and_criterion", ["transcriptId", "criterionKey"]),

  // Deterministic, code-computed checks (call-time legality, banned-phrase
  // regex). The brief wants code for deterministic things, the judge for the
  // semantic ones. These also feed the compliance judge as pre-verified facts.
  deterministicChecks: defineTable({
    evaluationId: v.id("evaluations"),
    key: v.string(), // "call_time" | "banned_phrase"
    passed: v.boolean(),
    detail: v.string(),
  }).index("by_evaluation", ["evaluationId"]),

  // Human gold labels — the ground truth used to validate the judge.
  humanLabels: defineTable({
    transcriptId: v.id("transcripts"),
    criterionKey: v.string(),
    verdict: v.optional(v.union(v.literal("pass"), v.literal("fail"))), // binary
    score: v.optional(v.number()), // 1-5 (scale) or 0-5 (rubric)
    note: v.string(), // human justification
    labeler: v.string(),
  })
    .index("by_transcript", ["transcriptId"])
    .index("by_criterion", ["criterionKey"])
    .index("by_transcript_and_criterion", ["transcriptId", "criterionKey"]),
});
