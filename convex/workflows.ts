import { v } from "convex/values";
import { WorkflowManager } from "@convex-dev/workflow";
import { components, internal } from "./_generated/api";

// The eval pipeline as a durable workflow. Why a workflow (not a bare
// ctx.scheduler fan-out): each judge call gets free retry/backoff against
// Anthropic 429/529 via { retry: true }, the run survives restarts, and status
// is durable — so a half-finished run never shows a fake verdict.
export const workflow = new WorkflowManager(components.workflow);

export const evalWorkflow = workflow.define({
  args: {
    evaluationId: v.id("evaluations"),
    transcriptId: v.id("transcripts"),
  },
  handler: async (step, args): Promise<null> => {
    // 1. Snapshot inputs + run deterministic checks, mark running.
    const run = await step.runMutation(internal.evaluations.beginRun, {
      evaluationId: args.evaluationId,
      transcriptId: args.transcriptId,
    });

    // 2. One isolated judge call per enabled criterion (sequential, journaled).
    for (const c of run.criteria) {
      try {
        const result = await step.runAction(
          internal.judge.judgeCriterion,
          {
            criterionKey: c.key,
            kind: c.kind,
            needsGroundTruth: c.needsGroundTruth,
            systemPrompt: c.systemPrompt,
            transcriptText: run.transcriptText,
            // Only ground-truth criteria see account data, so others can't leak
            // fabricated "facts" into their judgment.
            accountContext: c.needsGroundTruth ? run.accountContext : undefined,
            callMetadata: run.callMetadata,
          },
          { retry: true },
        );
        await step.runMutation(internal.evaluations.writeScore, {
          evaluationId: args.evaluationId,
          transcriptId: args.transcriptId,
          criterionKey: c.key,
          kind: c.kind,
          isGate: c.isGate,
          normalizedScore: result.normalizedScore,
          verdict: result.verdict,
          rawScore: result.rawScore,
          rationale: result.rationale,
          evidenceQuotes: result.evidenceQuotes,
          confidence: result.confidence,
        });
      } catch (e) {
        // A criterion that fails after retries is recorded as errored rather
        // than fabricating a score. finalize() will refuse to certify a PASS.
        await step.runMutation(internal.evaluations.writeScore, {
          evaluationId: args.evaluationId,
          transcriptId: args.transcriptId,
          criterionKey: c.key,
          kind: c.kind,
          isGate: c.isGate,
          normalizedScore: 0,
          rationale: "Judge call failed.",
          evidenceQuotes: [],
          confidence: 0,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }

    // 3. Aggregate gates + weighted quality score into the overall verdict.
    await step.runMutation(internal.evaluations.finalize, {
      evaluationId: args.evaluationId,
    });
    return null;
  },
});
