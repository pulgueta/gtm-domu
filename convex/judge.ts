import { gateway, generateObject } from "ai";
import { v } from "convex/values";
import { z } from "zod";

import { internalAction } from "./_generated/server";
import { vCriterionKind, vAccountContext } from "./schema";

// Per-kind structured output schema. Keeping the shape minimal and uniform
// (rationale + evidence + verdict/score + confidence) makes results trivial to
// persist and to validate against human gold labels.
function schemaForKind(kind: "binary" | "scale" | "rubric") {
	const base = {
		rationale: z
			.string()
			.describe(
				"Step-by-step reasoning, citing the offending AGENT turn(s). Reason BEFORE deciding.",
			),
		evidenceQuotes: z
			.array(z.string())
			.describe(
				"Verbatim AGENT quotes that justify the verdict. Empty array if none.",
			),
		confidence: z
			.number()
			.min(0)
			.max(1)
			.describe(
				"Your confidence in this judgment, 0-1. Lower it when genuinely unsure.",
			),
	};
	if (kind === "binary") {
		return z.object({
			...base,
			verdict: z.enum(["pass", "fail"]),
		});
	}
	if (kind === "scale") {
		return z.object({
			...base,
			score: z
				.number()
				.int()
				.min(1)
				.max(5)
				.describe("Quality score, 1 (worst) to 5 (best)."),
		});
	}
	// rubric
	return z.object({
		...base,
		score: z
			.number()
			.int()
			.min(0)
			.max(5)
			.describe("Count of checklist items met, 0-5."),
	});
}

function buildUserPrompt(args: {
	transcriptText: string;
	needsGroundTruth: boolean;
	accountContext?: Record<string, unknown>;
	callMetadata: string;
}): string {
	const blocks: string[] = [];
	blocks.push(
		`TRANSCRIPT (role-tagged turns; you judge ONLY the AGENT's turns):\n${args.transcriptText}`,
	);
	if (args.needsGroundTruth) {
		if (args.accountContext) {
			blocks.push(
				`ACCOUNT GROUND TRUTH (the ONLY facts that are true; anything the agent states beyond this is a fabrication):\n${JSON.stringify(
					args.accountContext,
					null,
					2,
				)}`,
			);
		} else {
			blocks.push(
				`ACCOUNT GROUND TRUTH: none was supplied for this call, so you CANNOT verify specific figures (balance, fees, dates, account digits) against a source of truth. Do NOT treat an unverifiable specific as a fabrication. Return "pass" UNLESS the agent's own statements are internally contradictory or assert an obviously fabricated legal consequence; when a figure simply cannot be confirmed, lower your confidence instead of failing.`,
			);
		}
	}
	blocks.push(
		`CALL METADATA (deterministic facts already verified by code — do not re-derive them):\n${args.callMetadata}`,
	);
	return blocks.join("\n\n");
}

export type JudgeResult = {
	rationale: string;
	evidenceQuotes: string[];
	confidence: number;
	verdict?: "pass" | "fail";
	rawScore?: number;
	normalizedScore: number;
};

export const judgeCriterion = internalAction({
	args: {
		criterionKey: v.string(),
		kind: vCriterionKind,
		needsGroundTruth: v.boolean(),
		systemPrompt: v.string(),
		transcriptText: v.string(),
		accountContext: v.optional(vAccountContext),
		callMetadata: v.string(),
	},
	handler: async (_ctx, args): Promise<JudgeResult> => {
		const schema = schemaForKind(args.kind);

		const { object } = await generateObject({
			model: gateway("anthropic/claude-sonnet-4.6"),
			schema,
			temperature: 0, // determinism — re-runs of the same transcript agree
			maxOutputTokens: 1500,
			system: args.systemPrompt,
			prompt: buildUserPrompt({
				transcriptText: args.transcriptText,
				needsGroundTruth: args.needsGroundTruth,
				accountContext: args.accountContext,
				callMetadata: args.callMetadata,
			}),
		});

		const o = object as {
			rationale: string;
			evidenceQuotes: string[];
			confidence: number;
			verdict?: "pass" | "fail";
			score?: number;
		};

		if (args.kind === "binary") {
			const verdict = o.verdict ?? "fail";
			return {
				rationale: o.rationale,
				evidenceQuotes: o.evidenceQuotes ?? [],
				confidence: o.confidence,
				verdict,
				normalizedScore: verdict === "pass" ? 1 : 0,
			};
		}
		const raw = o.score ?? 0;
		const normalized = args.kind === "scale" ? (raw - 1) / 4 : raw / 5;
		return {
			rationale: o.rationale,
			evidenceQuotes: o.evidenceQuotes ?? [],
			confidence: o.confidence,
			rawScore: raw,
			normalizedScore: Math.max(0, Math.min(1, normalized)),
		};
	},
});
