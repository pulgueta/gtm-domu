import { query } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { cohenKappaBinary, weightedKappa, kappaBand } from "./lib/metrics";

// Validate the judge against human gold labels. For each criterion we pair the
// human label with the judge's score from each transcript's latest completed
// evaluation, then compute agreement. This is the "how do you know the judge is
// right?" surface the brief weights most heavily.

type Pair = {
  transcriptId: string;
  transcriptTitle: string;
  evaluationId: string;
  judgeVerdict?: "pass" | "fail";
  judgeScore?: number;
  humanVerdict?: "pass" | "fail";
  humanScore?: number;
  rationale: string;
  confidence: number;
};

export const summary = query({
  args: {},
  handler: async (ctx) => {
    const criteria = (await ctx.db.query("criteria").take(100)).sort(
      (a, b) => a.order - b.order,
    );
    const transcripts = await ctx.db.query("transcripts").take(200);

    // Build, per transcript, the latest completed evaluation's score map + its
    // human labels.
    const perTranscript: {
      transcript: Doc<"transcripts">;
      evaluationId: string | null;
      scores: Map<string, Doc<"criterionScores">>;
      labels: Map<string, Doc<"humanLabels">>;
    }[] = [];

    for (const t of transcripts) {
      const evals = await ctx.db
        .query("evaluations")
        .withIndex("by_transcript", (q) => q.eq("transcriptId", t._id))
        .order("desc")
        .take(10);
      const latestCompleted = evals.find((e) => e.status === "completed") ?? null;
      const scores = new Map<string, Doc<"criterionScores">>();
      if (latestCompleted) {
        const rows = await ctx.db
          .query("criterionScores")
          .withIndex("by_evaluation", (q) => q.eq("evaluationId", latestCompleted._id))
          .take(50);
        for (const r of rows) if (!r.error) scores.set(r.criterionKey, r);
      }
      const labelRows = await ctx.db
        .query("humanLabels")
        .withIndex("by_transcript", (q) => q.eq("transcriptId", t._id))
        .take(50);
      const labels = new Map<string, Doc<"humanLabels">>();
      for (const l of labelRows) labels.set(l.criterionKey, l);
      perTranscript.push({
        transcript: t,
        evaluationId: latestCompleted?._id ?? null,
        scores,
        labels,
      });
    }

    const results = criteria
      .filter((c) => c.enabled)
      .map((c) => {
        const pairs: Pair[] = [];
        for (const row of perTranscript) {
          const score = row.scores.get(c.key);
          const label = row.labels.get(c.key);
          if (!score || !label) continue; // need both judge and human to compare
          pairs.push({
            transcriptId: row.transcript._id,
            transcriptTitle: row.transcript.title,
            evaluationId: row.evaluationId!,
            judgeVerdict: score.verdict,
            judgeScore: score.rawScore,
            humanVerdict: label.verdict,
            humanScore: label.score,
            rationale: score.rationale,
            confidence: score.confidence,
          });
        }

        let metrics: Record<string, unknown> = { n: pairs.length };
        let band = "n/a";
        const disagreements: Pair[] = [];

        if (c.kind === "binary") {
          const judge = pairs.map((p) => p.judgeVerdict!).filter(Boolean);
          const human = pairs.map((p) => p.humanVerdict!).filter(Boolean);
          const m = cohenKappaBinary(judge, human);
          metrics = m;
          band = kappaBand(m.kappa);
          for (const p of pairs) {
            if (p.judgeVerdict !== p.humanVerdict) disagreements.push(p);
          }
        } else {
          const lo = c.kind === "rubric" ? 0 : 1;
          const hi = 5;
          const judge = pairs.map((p) => p.judgeScore ?? 0);
          const human = pairs.map((p) => p.humanScore ?? 0);
          const m = weightedKappa(judge, human, lo, hi);
          metrics = m;
          band = kappaBand(m.weightedKappa);
          for (const p of pairs) {
            if (Math.abs((p.judgeScore ?? 0) - (p.humanScore ?? 0)) >= 1) disagreements.push(p);
          }
        }

        // Rank disagreements: gate false-negatives (judge PASS, human FAIL) are
        // the dangerous case — surface them first.
        disagreements.sort((x, y) => {
          const sev = (p: Pair) =>
            p.judgeVerdict === "pass" && p.humanVerdict === "fail"
              ? 3
              : p.judgeVerdict === "fail" && p.humanVerdict === "pass"
                ? 2
                : Math.abs((x.judgeScore ?? 0) - (x.humanScore ?? 0));
          return sev(y) - sev(x);
        });

        return {
          key: c.key,
          name: c.name,
          kind: c.kind,
          isGate: c.isGate,
          subjective: c.key === "empathy",
          metrics,
          band,
          disagreements,
        };
      });

    const labeledTranscripts = perTranscript.filter((r) => r.labels.size > 0).length;
    const scoredTranscripts = perTranscript.filter((r) => r.scores.size > 0).length;

    return {
      criteria: results,
      coverage: {
        totalTranscripts: transcripts.length,
        labeledTranscripts,
        scoredTranscripts,
      },
    };
  },
});
