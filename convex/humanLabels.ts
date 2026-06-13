import { v } from "convex/values";
import { mutation } from "./_generated/server";

// Upsert a human gold label for (transcript, criterion). This is how the gold
// set is built inside the product, so the validation view has ground truth to
// measure the judge against without a separate labeling notebook.
export const set = mutation({
  args: {
    transcriptId: v.id("transcripts"),
    criterionKey: v.string(),
    verdict: v.optional(v.union(v.literal("pass"), v.literal("fail"))),
    score: v.optional(v.number()),
    note: v.string(),
    labeler: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("humanLabels")
      .withIndex("by_transcript_and_criterion", (q) =>
        q.eq("transcriptId", args.transcriptId).eq("criterionKey", args.criterionKey),
      )
      .unique();
    if (existing) {
      await ctx.db.patch("humanLabels", existing._id, {
        verdict: args.verdict,
        score: args.score,
        note: args.note,
        labeler: args.labeler,
      });
      return existing._id;
    }
    return await ctx.db.insert("humanLabels", args);
  },
});
