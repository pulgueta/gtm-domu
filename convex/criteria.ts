import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { vCriterionKind } from "./schema";

// Read all criteria in display order (enabled and disabled — the manager shows
// both). Bounded by design: a handful of criteria.
export const list = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("criteria").take(100);
    return all.sort((a, b) => a.order - b.order);
  },
});

// Update an existing criterion (the lever a non-engineer pulls: name, prompt,
// weight, kind, gate, enabled). The judge reads these at run time, so edits
// take effect on the next eval with no deploy.
export const update = mutation({
  args: {
    id: v.id("criteria"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    kind: v.optional(vCriterionKind),
    isGate: v.optional(v.boolean()),
    needsGroundTruth: v.optional(v.boolean()),
    weight: v.optional(v.number()),
    systemPrompt: v.optional(v.string()),
    enabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { id, ...patch } = args;
    const existing = await ctx.db.get("criteria", id);
    if (!existing) throw new Error("Criterion not found");
    // Drop undefined keys so we only patch what was provided.
    const clean: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(patch)) {
      if (val !== undefined) clean[k] = val;
    }
    await ctx.db.patch("criteria", id, clean);
    return null;
  },
});

// Create a brand-new criterion (e.g. a CS lead adds "PCI / card-data handling").
export const create = mutation({
  args: {
    key: v.string(),
    name: v.string(),
    description: v.string(),
    kind: vCriterionKind,
    isGate: v.boolean(),
    needsGroundTruth: v.boolean(),
    weight: v.number(),
    systemPrompt: v.string(),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("criteria")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (existing) throw new Error(`A criterion with key "${args.key}" already exists.`);
    const count = (await ctx.db.query("criteria").take(100)).length;
    return await ctx.db.insert("criteria", { ...args, order: count });
  },
});
