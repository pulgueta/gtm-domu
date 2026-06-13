import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  ArrowRightIcon,
  DatabaseIcon,
  GavelIcon,
  ScaleIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { View } from "../App";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  InfoHint,
  OverallVerdictBadge,
  ScoreMeter,
  StatCard,
} from "@/components/widgets";
import { fmtPct, isIncompleteTranscript, relativeTime } from "../lib/format";

function HowItWorks({ navigate }: { navigate: (v: View) => void }) {
  const steps = [
    {
      n: 1,
      title: "Bring in calls",
      body: "Paste a transcript, load the bundled sample set, or stream them from a Vapi end-of-call webhook.",
    },
    {
      n: 2,
      title: "Run the eval",
      body: "Claude judges each criterion with structured output; deterministic checks run in code. Gates can fail a call outright.",
    },
    {
      n: 3,
      title: "Read & trust the verdict",
      body: "Per-criterion rationale with the offending lines — then check the judge itself against human gold labels.",
    },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>How this works</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="flex gap-3">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-medium text-primary">
              {s.n}
            </div>
            <div className="flex flex-col gap-0.5">
              <div className="text-sm font-medium">{s.title}</div>
              <p className="text-xs leading-relaxed text-muted-foreground">{s.body}</p>
            </div>
          </div>
        ))}
      </CardContent>
      <CardContent>
        <Button onClick={() => navigate({ name: "transcripts" })}>
          Go to transcripts
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </CardContent>
    </Card>
  );
}

export function OverviewView({ navigate }: { navigate: (v: View) => void }) {
  const transcripts = useQuery(api.transcripts.list);
  const summary = useQuery(api.validation.summary);
  const seed = useMutation(api.seed.seed);

  const loading = transcripts === undefined || summary === undefined;

  if (loading) {
    return (
      <div className="flex flex-col gap-5 px-8 py-6">
        <Skeleton className="h-7 w-48" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-48" />
      </div>
    );
  }

  function loadSample() {
    toast.promise(seed({}), {
      loading: "Loading the bundled sample set…",
      success: "Sample calls, criteria, gold labels & scores loaded.",
      error: "Could not load sample data.",
    });
  }

  if (transcripts.length === 0) {
    return (
      <div className="px-8 py-6">
        <header className="mb-5">
          <h1 className="font-heading text-xl font-semibold">Overview</h1>
        </header>
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <DatabaseIcon />
            </EmptyMedia>
            <EmptyTitle>No calls yet</EmptyTitle>
            <EmptyDescription>
              Load the bundled sample set — 2 clean calls + 4 with distinct FDCPA violations, each
              with human gold labels and sample judge scores — to see the whole tool light up.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={() => void loadSample()}>
            <DatabaseIcon data-icon="inline-start" />
            Load sample data
          </Button>
        </Empty>
      </div>
    );
  }

  // ---- derive the wide-picture metrics from existing queries ----
  // Incomplete / cut-off calls are noise, not signal — keep them out of the
  // headline pass-rate and quality average so a few dropped calls can't skew the
  // story. They're still listed (flagged) on the Transcripts queue.
  const completedAll = transcripts.filter((t) => t.latestEvaluation?.status === "completed");
  const incompleteCount = completedAll.filter((t) => isIncompleteTranscript(t.rawText)).length;
  const completed = completedAll.filter((t) => !isIncompleteTranscript(t.rawText));
  const n = completed.length;
  const gatePass = completed.filter((t) => t.latestEvaluation?.passedAllGates).length;
  const verdicts = { PASS: 0, NEEDS_REVIEW: 0, FAIL: 0 };
  let qualitySum = 0;
  let qualityN = 0;
  const gateFailTally: Record<string, number> = {};
  for (const t of completed) {
    const ev = t.latestEvaluation;
    if (ev.overallVerdict) verdicts[ev.overallVerdict]++;
    if (ev.qualityScore !== undefined) {
      qualitySum += ev.qualityScore;
      qualityN++;
    }
    for (const g of ev.failedGates ?? []) gateFailTally[g] = (gateFailTally[g] ?? 0) + 1;
  }
  const avgQuality = qualityN > 0 ? Math.round(qualitySum / qualityN) : null;

  const keyName = new Map(summary.criteria.map((c) => [c.key, c.name]));
  const gateFails = Object.entries(gateFailTally).sort((a, b) => b[1] - a[1]);
  const maxGateFail = gateFails.reduce((m, [, c]) => Math.max(m, c), 0);

  // Judge agreement headline + missed violations across the gold set.
  const paired = summary.criteria.filter((c) => (c.metrics as { n?: number }).n);
  const meanAgreement =
    paired.length > 0
      ? paired.reduce((acc, c) => {
          const m = c.metrics as { agreement?: number; exactAgreement?: number };
          return acc + (c.kind === "binary" ? (m.agreement ?? 0) : (m.exactAgreement ?? 0));
        }, 0) / paired.length
      : NaN;
  const missedViolations = summary.criteria.reduce((acc, c) => {
    const ds = c.disagreements as { judgeVerdict?: string; humanVerdict?: string }[];
    return acc + ds.filter((d) => d.judgeVerdict === "pass" && d.humanVerdict === "fail").length;
  }, 0);

  const recent = transcripts.filter((t) => t.latestEvaluation).slice(0, 6);

  return (
    <div className="flex flex-col gap-5 px-8 py-6">
      <header>
        <h1 className="font-heading text-xl font-semibold">Overview</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Voice-agent quality at a glance — what shipped, what&apos;s failing, and whether the judge
          can be trusted.
        </p>
      </header>

      <HowItWorks navigate={navigate} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="Calls evaluated"
          value={n}
          hint={
            incompleteCount > 0
              ? `${incompleteCount} incomplete excluded`
              : `${transcripts.length} imported`
          }
        />
        <StatCard
          label="Gate pass rate"
          value={n > 0 ? fmtPct(gatePass / n) : "—"}
          hint={`${n - gatePass} legally defective`}
          tone={n > 0 && gatePass / n >= 0.8 ? "pass" : "fail"}
          info="Share of evaluated calls that passed every hard compliance gate. A single gate failure makes a call legally defective."
        />
        <StatCard
          label="Avg quality"
          value={avgQuality ?? "—"}
          hint="0–100, gate-passing calls weighted"
          tone={avgQuality !== null && avgQuality >= 70 ? "pass" : "warn"}
        />
        <StatCard
          label="Judge agreement"
          value={Number.isNaN(meanAgreement) ? "Not validated" : fmtPct(meanAgreement)}
          hint={
            Number.isNaN(meanAgreement)
              ? "no human gold labels yet"
              : missedViolations > 0
                ? `${missedViolations} missed violation${missedViolations > 1 ? "s" : ""}`
                : "vs human gold labels"
          }
          tone={Number.isNaN(meanAgreement) ? "warn" : meanAgreement >= 0.8 ? "pass" : "warn"}
          info="Mean agreement between the judge and human gold labels across criteria. A human reviewer sets gold labels on the Judge-vs-human tab; until then the judge is unvalidated. Validate before trusting at scale (target ≥ 80%)."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Where calls are failing */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TriangleAlertIcon className="size-4 text-muted-foreground" />
              Where calls are failing
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {gateFails.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No gate failures across evaluated calls.
              </p>
            ) : (
              gateFails.map(([key, count]) => (
                <div key={key} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{keyName.get(key) ?? key}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {count} call{count > 1 ? "s" : ""}
                    </span>
                  </div>
                  <ScoreMeter value={maxGateFail ? count / maxGateFail : 0} tone="fail" />
                </div>
              ))
            )}
            <Separator className="my-1" />
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-pass" /> {verdicts.PASS} pass
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-warn" /> {verdicts.NEEDS_REVIEW} review
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-fail" /> {verdicts.FAIL} fail
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Recent evaluations */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GavelIcon className="size-4 text-muted-foreground" />
              Recent evaluations
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col">
            {recent.map((t, i) => {
              const ev = t.latestEvaluation;
              return (
                <button
                  key={t._id}
                  onClick={() =>
                    navigate({ name: "evaluation", evaluationId: ev._id })
                  }
                  className={cn(
                    "-mx-2 flex items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted",
                    i !== recent.length - 1 && "border-b",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{t.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {ev.status === "completed"
                        ? `quality ${ev.qualityScore ?? "—"} · ${relativeTime(ev.completedAt ?? ev.startedAt)}`
                        : ev.status}
                    </div>
                  </div>
                  {ev.status === "completed" ? (
                    <OverallVerdictBadge verdict={ev.overallVerdict} />
                  ) : (
                    <span className="text-xs text-muted-foreground">{ev.status}</span>
                  )}
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ScaleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="text-sm">
              <span className="font-medium">Can you trust the judge?</span>{" "}
              <span className="text-muted-foreground">
                {Number.isNaN(meanAgreement)
                  ? "Add human gold labels to validate it."
                  : `${fmtPct(meanAgreement)} agreement with human reviewers across the gold set` +
                    (missedViolations > 0
                      ? ` · ${missedViolations} missed violation${missedViolations > 1 ? "s" : ""} to investigate.`
                      : ".")}
              </span>
              <InfoHint className="ml-1 align-middle">
                In a regulated domain an unvalidated compliance judge is worthless. The validation
                view measures agreement (Cohen&apos;s κ, violation recall) per criterion.
              </InfoHint>
            </div>
          </div>
          <Button variant="outline" onClick={() => navigate({ name: "validation" })}>
            {Number.isNaN(meanAgreement) ? "Start validating the judge" : "Open judge validation"}
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
