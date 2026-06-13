import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { vSource, vAccountContext } from "./schema";

// List transcripts joined with their latest evaluation, for the table view.
export const list = query({
  args: {},
  handler: async (ctx) => {
    const transcripts = await ctx.db.query("transcripts").order("desc").take(200);
    return await Promise.all(
      transcripts.map(async (t) => {
        const evals = await ctx.db
          .query("evaluations")
          .withIndex("by_transcript", (q) => q.eq("transcriptId", t._id))
          .order("desc")
          .take(1);
        const latest = evals[0] ?? null;
        let criteriaPassCount: { passed: number; total: number } | null = null;
        if (latest && latest.status === "completed") {
          const scores = await ctx.db
            .query("criterionScores")
            .withIndex("by_evaluation", (q) => q.eq("evaluationId", latest._id))
            .take(50);
          const total = scores.length;
          const passed = scores.filter((s) =>
            s.verdict ? s.verdict === "pass" : s.normalizedScore >= 0.6,
          ).length;
          criteriaPassCount = { passed, total };
        }
        return {
          ...t,
          latestEvaluation: latest,
          criteriaPassCount,
        };
      }),
    );
  },
});

export const get = query({
  args: { id: v.id("transcripts") },
  handler: async (ctx, args) => {
    return await ctx.db.get("transcripts", args.id);
  },
});

// Create a transcript from pasted/imported text.
export const create = mutation({
  args: {
    title: v.string(),
    source: vSource,
    rawText: v.string(),
    accountContext: v.optional(vAccountContext),
    callTimestamp: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("transcripts", args);
  },
});

export const remove = mutation({
  args: { id: v.id("transcripts") },
  handler: async (ctx, args) => {
    // Cascade: delete this transcript's evaluations, their scores+checks, and
    // its human labels. Bounded sets for a take-home; batch if it ever grows.
    const evals = await ctx.db
      .query("evaluations")
      .withIndex("by_transcript", (q) => q.eq("transcriptId", args.id))
      .take(200);
    for (const e of evals) {
      const scores = await ctx.db
        .query("criterionScores")
        .withIndex("by_evaluation", (q) => q.eq("evaluationId", e._id))
        .take(200);
      for (const s of scores) await ctx.db.delete("criterionScores", s._id);
      const checks = await ctx.db
        .query("deterministicChecks")
        .withIndex("by_evaluation", (q) => q.eq("evaluationId", e._id))
        .take(200);
      for (const c of checks) await ctx.db.delete("deterministicChecks", c._id);
      await ctx.db.delete("evaluations", e._id);
    }
    const labels = await ctx.db
      .query("humanLabels")
      .withIndex("by_transcript", (q) => q.eq("transcriptId", args.id))
      .take(200);
    for (const l of labels) await ctx.db.delete("humanLabels", l._id);
    await ctx.db.delete("transcripts", args.id);
    return null;
  },
});
