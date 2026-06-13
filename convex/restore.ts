import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import {
  vAccountContext,
  vCriterionKind,
  vEvalStatus,
  vOverallVerdict,
  vSource,
} from "./schema";

// ---------------------------------------------------------------------------
// One-off recovery: faithfully re-insert a previously-captured call (transcript
// + its completed evaluation + per-criterion scores + deterministic checks)
// without re-running the judge. Idempotent by vapiCallId. Used to restore real
// Vapi calls that were wiped by the (now non-destructive) sample seed.
// ---------------------------------------------------------------------------
export const restoreCall = internalMutation({
  args: {
    transcript: v.object({
      title: v.string(),
      source: vSource,
      rawText: v.string(),
      accountContext: v.optional(vAccountContext),
      callTimestamp: v.optional(v.string()),
      vapiCallId: v.optional(v.string()),
    }),
    evaluation: v.object({
      status: vEvalStatus,
      judgeModel: v.string(),
      overallVerdict: v.optional(vOverallVerdict),
      qualityScore: v.optional(v.number()),
      passedAllGates: v.optional(v.boolean()),
      failedGates: v.optional(v.array(v.string())),
      startedAt: v.number(),
      completedAt: v.optional(v.number()),
    }),
    scores: v.array(
      v.object({
        criterionKey: v.string(),
        kind: vCriterionKind,
        isGate: v.boolean(),
        normalizedScore: v.number(),
        verdict: v.optional(v.union(v.literal("pass"), v.literal("fail"))),
        rawScore: v.optional(v.number()),
        rationale: v.string(),
        evidenceQuotes: v.array(v.string()),
        confidence: v.number(),
        error: v.optional(v.string()),
      }),
    ),
    checks: v.array(
      v.object({ key: v.string(), passed: v.boolean(), detail: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    // Idempotent: skip if this call already exists.
    if (args.transcript.vapiCallId) {
      const existing = await ctx.db
        .query("transcripts")
        .withIndex("by_vapiCallId", (q) =>
          q.eq("vapiCallId", args.transcript.vapiCallId),
        )
        .unique();
      if (existing) return { skipped: true, transcriptId: existing._id };
    }

    const transcriptId = await ctx.db.insert("transcripts", args.transcript);
    const evaluationId = await ctx.db.insert("evaluations", {
      ...args.evaluation,
      transcriptId,
    });
    for (const s of args.scores) {
      await ctx.db.insert("criterionScores", { ...s, evaluationId, transcriptId });
    }
    for (const c of args.checks) {
      await ctx.db.insert("deterministicChecks", { ...c, evaluationId });
    }
    return { skipped: false, transcriptId, evaluationId };
  },
});
