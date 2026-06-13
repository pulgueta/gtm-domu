import { v } from "convex/values";
import { vWorkflowId, vResultValidator } from "@convex-dev/workflow";

import {
	query,
	mutation,
	internalMutation,
	internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { workflow } from "./workflows";
import { runDeterministicChecks } from "./lib/checks";
import { vCriterionKind } from "./schema";

// ---------------------------------------------------------------------------
// Public: kick off an eval run. Records intent, then starts the durable
// workflow that fans out one judge call per criterion. (client -> mutation ->
// workflow.start -> per-criterion internalAction -> mutation, per guidelines.)
// ---------------------------------------------------------------------------
export const start = mutation({
	args: { transcriptId: v.id("transcripts") },
	handler: async (ctx, args) => {
		const transcript = await ctx.db.get("transcripts", args.transcriptId);
		if (!transcript) throw new Error("Transcript not found");

		const evaluationId = await ctx.db.insert("evaluations", {
			transcriptId: args.transcriptId,
			status: "queued",
			judgeModel: "anthropic/claude-sonnet-4.6",
			startedAt: Date.now(),
		});

		const workflowId = await workflow.start(
			ctx,
			internal.workflows.evalWorkflow,
			{ evaluationId, transcriptId: args.transcriptId },
			{
				onComplete: internal.evaluations.onWorkflowComplete,
				context: { evaluationId },
			},
		);
		await ctx.db.patch("evaluations", evaluationId, { workflowId });
		return evaluationId;
	},
});

// ---------------------------------------------------------------------------
// Internal: workflow steps
// ---------------------------------------------------------------------------

// Snapshot the data the judge calls need, run code-based checks, mark running.
export const beginRun = internalMutation({
	args: {
		evaluationId: v.id("evaluations"),
		transcriptId: v.id("transcripts"),
	},
	handler: async (ctx, args) => {
		const transcript = await ctx.db.get("transcripts", args.transcriptId);
		if (!transcript) throw new Error("Transcript not found");

		await ctx.db.patch("evaluations", args.evaluationId, { status: "running" });

		// Deterministic checks (call-time legality, banned-phrase scan).
		const checks = runDeterministicChecks(
			transcript.rawText,
			transcript.callTimestamp,
		);
		for (const c of checks) {
			await ctx.db.insert("deterministicChecks", {
				evaluationId: args.evaluationId,
				key: c.key,
				passed: c.passed,
				detail: c.detail,
			});
		}
		const callMetadata = checks
			.map((c) => `- ${c.key}: ${c.detail}`)
			.join("\n");

		const allCriteria = await ctx.db.query("criteria").take(100);
		const criteria = allCriteria
			.filter((c) => c.enabled)
			.sort((a, b) => a.order - b.order)
			.map((c) => ({
				key: c.key,
				name: c.name,
				kind: c.kind,
				isGate: c.isGate,
				needsGroundTruth: c.needsGroundTruth,
				weight: c.weight,
				systemPrompt: c.systemPrompt,
			}));

		return {
			transcriptText: transcript.rawText,
			accountContext: transcript.accountContext,
			callMetadata,
			criteria,
		};
	},
});

// Persist one criterion's judge result (or its error).
export const writeScore = internalMutation({
	args: {
		evaluationId: v.id("evaluations"),
		transcriptId: v.id("transcripts"),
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
	},
	handler: async (ctx, args) => {
		await ctx.db.insert("criterionScores", args);
		return null;
	},
});

// Aggregate: gates first, then weighted quality score. A failed (or
// un-scoreable) gate can never be rescued by a high quality score.
export const finalize = internalMutation({
	args: { evaluationId: v.id("evaluations") },
	handler: async (ctx, args) => {
		const scores = await ctx.db
			.query("criterionScores")
			.withIndex("by_evaluation", (q) =>
				q.eq("evaluationId", args.evaluationId),
			)
			.take(50);

		const gateScores = scores.filter((s) => s.isGate);
		const failedGates = gateScores
			.filter((s) => !s.error && s.verdict === "fail")
			.map((s) => s.criterionKey);
		const gateErrored = gateScores
			.filter((s) => s.error)
			.map((s) => s.criterionKey);
		const passedAllGates = failedGates.length === 0 && gateErrored.length === 0;

		// Weighted quality score from non-gate, non-errored criteria.
		const scored = scores.filter((s) => !s.isGate && !s.error);
		const criteria = await ctx.db.query("criteria").take(100);
		const weightByKey = new Map(criteria.map((c) => [c.key, c.weight]));
		let weightedSum = 0;
		let weightTotal = 0;
		for (const s of scored) {
			const w = weightByKey.get(s.criterionKey) ?? 0;
			weightedSum += s.normalizedScore * w;
			weightTotal += w;
		}
		const qualityScore =
			weightTotal > 0 ? Math.round((100 * weightedSum) / weightTotal) : 0;

		const overallVerdict =
			failedGates.length > 0
				? "FAIL"
				: !passedAllGates
					? "NEEDS_REVIEW"
					: qualityScore >= 70
						? "PASS"
						: "NEEDS_REVIEW";

		await ctx.db.patch("evaluations", args.evaluationId, {
			status: "completed",
			overallVerdict,
			qualityScore,
			passedAllGates,
			failedGates,
			completedAt: Date.now(),
		});
		return null;
	},
});

// Safety net: if the workflow itself errors/cancels, mark the eval failed.
export const onWorkflowComplete = internalMutation({
	args: {
		workflowId: vWorkflowId,
		result: vResultValidator,
		context: v.object({ evaluationId: v.id("evaluations") }),
	},
	handler: async (ctx, args) => {
		if (args.result.kind === "success") return null;
		const evaluation = await ctx.db.get(
			"evaluations",
			args.context.evaluationId,
		);
		if (!evaluation || evaluation.status === "completed") return null;
		await ctx.db.patch("evaluations", args.context.evaluationId, {
			status: "failed",
			error:
				args.result.kind === "failed" ? args.result.error : "Workflow canceled",
			completedAt: Date.now(),
		});
		return null;
	},
});

// ---------------------------------------------------------------------------
// Public: read the full result of one evaluation for the detail view.
// ---------------------------------------------------------------------------
export const getDetail = query({
	args: { evaluationId: v.id("evaluations") },
	handler: async (ctx, args) => {
		const evaluation = await ctx.db.get("evaluations", args.evaluationId);
		if (!evaluation) return null;
		const transcript = await ctx.db.get("transcripts", evaluation.transcriptId);
		const scores = await ctx.db
			.query("criterionScores")
			.withIndex("by_evaluation", (q) =>
				q.eq("evaluationId", args.evaluationId),
			)
			.take(50);
		const checks = await ctx.db
			.query("deterministicChecks")
			.withIndex("by_evaluation", (q) =>
				q.eq("evaluationId", args.evaluationId),
			)
			.take(50);
		const criteria = (await ctx.db.query("criteria").take(100)).sort(
			(a, b) => a.order - b.order,
		);
		const humanLabels = transcript
			? await ctx.db
					.query("humanLabels")
					.withIndex("by_transcript", (q) =>
						q.eq("transcriptId", transcript._id),
					)
					.take(50)
			: [];
		return { evaluation, transcript, scores, checks, criteria, humanLabels };
	},
});

// Internal helper used by seed to fetch criteria snapshots (kept for parity).
export const _enabledCriteria = internalQuery({
	args: {},
	handler: async (ctx) => {
		const all = await ctx.db.query("criteria").take(100);
		return all.filter((c) => c.enabled).sort((a, b) => a.order - b.order);
	},
});
