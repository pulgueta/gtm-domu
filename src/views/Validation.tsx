import { useQuery } from "convex/react";
import { ArrowUpRightIcon, ShieldXIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { View } from "../App";
import { cn } from "@/lib/utils";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoHint, KappaBandBadge, StatCard } from "@/components/widgets";
import { fmtNum, fmtPct } from "../lib/format";

type Disagreement = {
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

type Confusion = {
  bothFail: number;
  judgeOnlyFail: number;
  humanOnlyFail: number;
  bothPass: number;
};

function ConfusionCell({ n, danger }: { n: number; danger?: boolean }) {
  return (
    <td
      className={cn(
        "border px-3 py-1.5 text-center font-mono tabular-nums",
        danger && n > 0 && "bg-fail/10 font-medium text-fail-foreground",
      )}
    >
      {n}
    </td>
  );
}

function ConfusionMatrix({ c }: { c: Confusion }) {
  return (
    <table className="text-xs">
      <thead>
        <tr className="text-muted-foreground">
          <th className="px-2 py-1" />
          <th className="px-2 py-1 font-medium">Human FAIL</th>
          <th className="px-2 py-1 font-medium">Human PASS</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th className="px-2 py-1 text-left font-medium text-muted-foreground">Judge FAIL</th>
          <ConfusionCell n={c.bothFail} />
          <ConfusionCell n={c.judgeOnlyFail} />
        </tr>
        <tr>
          <th className="px-2 py-1 text-left font-medium text-muted-foreground">Judge PASS</th>
          <ConfusionCell n={c.humanOnlyFail} danger />
          <ConfusionCell n={c.bothPass} />
        </tr>
      </tbody>
    </table>
  );
}

function DisagreementRow({
  d,
  onOpen,
}: {
  d: Disagreement;
  onOpen: (id: Id<"evaluations">) => void;
}) {
  const judge = d.judgeVerdict ?? d.judgeScore;
  const human = d.humanVerdict ?? d.humanScore;
  const falseNeg = d.judgeVerdict === "pass" && d.humanVerdict === "fail";
  return (
    <button
      onClick={() => onOpen(d.evaluationId as Id<"evaluations">)}
      className="flex w-full items-start gap-3 rounded-md border bg-card px-3 py-2 text-left transition-colors hover:bg-muted"
    >
      <div className="shrink-0 pt-0.5">
        {falseNeg ? (
          <Badge variant="fail">
            <ShieldXIcon data-icon="inline-start" />
            missed violation
          </Badge>
        ) : (
          <Badge variant="warn">disagree</Badge>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{d.transcriptTitle}</div>
        <div className="text-xs text-muted-foreground">
          judge <span className="font-mono text-foreground">{String(judge)}</span> · human{" "}
          <span className="font-mono text-foreground">{String(human)}</span> · confidence{" "}
          <span className="font-mono">{d.confidence.toFixed(2)}</span>
        </div>
        <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{d.rationale}</div>
      </div>
      <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function ValidationView({ navigate }: { navigate: (v: View) => void }) {
  const summary = useQuery(api.validation.summary);
  const openEval = (id: Id<"evaluations">) => navigate({ name: "evaluation", evaluationId: id });

  if (summary === undefined) {
    return (
      <div className="flex flex-col gap-4 px-8 py-6">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  return (
    <div className="px-8 py-6">
      <header className="mb-4">
        <h1 className="font-heading text-xl font-semibold">Judge validation</h1>
        <p className="mt-0.5 max-w-[72ch] text-sm text-muted-foreground">
          How do we know the judge is right? Each criterion&apos;s output is compared against human
          gold labels. In a regulated domain an unvalidated compliance judge is worthless — so this
          is the screen that turns a script into something a client can trust.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>
            {summary.coverage.labeledTranscripts}/{summary.coverage.totalTranscripts} transcripts
            human-labeled
          </span>
          <span>·</span>
          <span>{summary.coverage.scoredTranscripts} judge-scored</span>
        </div>
      </header>

      <Card className="mb-4">
        <CardContent className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              [
                "Human gold label",
                "a reviewer's own verdict on a call — the ground truth the judge is graded against.",
              ],
              [
                "Agreement",
                "how often the judge's verdict matches the human's, as a %. Target ≥ 80%.",
              ],
              [
                "Cohen's κ",
                "agreement corrected for chance: 1.0 = perfect, 0 = no better than a coin flip. ≥ 0.6 is the bar.",
              ],
              [
                "Violation recall",
                "of the violations humans flagged, how many the judge caught — a miss is the dangerous error.",
              ],
            ] as const
          ).map(([term, def]) => (
            <div key={term}>
              <span className="font-medium text-foreground">{term}</span>{" "}
              <span className="text-muted-foreground">— {def}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4">
        {summary.criteria.map((crit) => {
          const m = crit.metrics as Record<string, number>;
          const isBinary = crit.kind === "binary";
          const kappa = isBinary ? m.kappa : m.weightedKappa;
          const n = m.n ?? 0;
          const lowN = n < 10;
          const primaryAgreement = isBinary ? m.agreement : m.exactAgreement;
          return (
            <Card key={crit.key}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {crit.name}
                  {crit.isGate && <Badge variant="outline">gate</Badge>}
                  {crit.subjective && (
                    <Badge variant="warn">
                      <TriangleAlertIcon data-icon="inline-start" />
                      subjective — lower ceiling
                    </Badge>
                  )}
                  {n > 0 && <KappaBandBadge band={crit.band} />}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {n === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No paired judge + human labels yet. Run an eval and add gold labels (on a
                    call&apos;s “Judge vs human” tab) to validate this criterion.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <StatCard
                        label="Agreement"
                        value={fmtPct(primaryAgreement)}
                        hint={isBinary ? "judge = human" : `${fmtPct(m.adjacentAgreement)} within ±1`}
                        tone={primaryAgreement >= 0.8 ? "pass" : "warn"}
                      />
                      <StatCard
                        label={isBinary ? "Cohen's κ" : "Weighted κ"}
                        value={fmtNum(kappa)}
                        hint={crit.band}
                        tone={kappa >= 0.6 ? "pass" : kappa >= 0.4 ? "warn" : "fail"}
                        info="Agreement corrected for chance. Landis–Koch: 0.41–0.60 moderate, 0.61–0.80 substantial, 0.81+ almost perfect."
                      />
                      <StatCard
                        label="Paired n"
                        value={n}
                        hint={lowN ? "too small to trust" : "gold coverage"}
                        tone={lowN ? "warn" : "neutral"}
                      />
                      {isBinary ? (
                        <StatCard
                          label="Violation recall"
                          value={fmtPct(m.recall)}
                          hint="of flagged violations caught"
                          tone={Number.isNaN(m.recall) || m.recall >= 0.9 ? "pass" : "fail"}
                          info="Of the violations humans flagged, the share the judge also caught. A missed violation (judge PASS, human FAIL) is the dangerous false negative."
                        />
                      ) : (
                        <StatCard label="Exact match" value={fmtPct(m.exactAgreement)} hint="judge = human" />
                      )}
                    </div>

                    {isBinary && (
                      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
                        <div>
                          <div className="mb-1 flex items-center gap-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                            Confusion
                            <InfoHint>
                              Shaded cell = false negatives (judge passed a call humans flagged) —
                              the dangerous failure for a compliance gate.
                            </InfoHint>
                          </div>
                          <ConfusionMatrix c={(crit.metrics as { confusion: Confusion }).confusion} />
                        </div>
                      </div>
                    )}

                    {lowN && (
                      <p className="text-xs text-warn-foreground">
                        Only {n} paired examples — label ~20+ before trusting this κ. 100% agreement
                        here means the set is too small, not that the judge is perfect.
                      </p>
                    )}

                    {crit.disagreements.length > 0 ? (
                      <Accordion>
                        <AccordionItem value="disagreements" className="border-b-0">
                          <AccordionTrigger className="text-xs font-medium tracking-wide text-muted-foreground uppercase hover:no-underline">
                            Disagreements ({crit.disagreements.length}) — worst first
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="flex flex-col gap-1.5">
                              {(crit.disagreements as Disagreement[]).map((d, i) => (
                                <DisagreementRow key={i} d={d} onOpen={openEval} />
                              ))}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      </Accordion>
                    ) : (
                      <p className="text-xs text-pass-foreground">
                        No judge-vs-human disagreements on this criterion.
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
