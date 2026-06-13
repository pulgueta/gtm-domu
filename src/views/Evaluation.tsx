import { useRef, useState, type RefObject } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  CheckIcon,
  RotateCwIcon,
  ScaleIcon,
  ShieldCheckIcon,
  ShieldXIcon,
  TriangleAlertIcon,
  PlusIcon,
  PencilIcon,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import type { View } from "../App";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  AgreementBadge,
  ConfidenceBadge,
  IncompleteBadge,
  ScoreMeter,
  VerdictBadge,
} from "@/components/widgets";
import {
  isIncompleteTranscript,
  parseTurns,
  relativeTime,
  turnStats,
  type Turn,
} from "../lib/format";

// ---------------------------------------------------------------------------
// Gate banner
// ---------------------------------------------------------------------------
function GateBanner({
  evaluation,
  criteria,
  scoreByKey,
  onEvidence,
}: {
  evaluation: Doc<"evaluations">;
  criteria: Doc<"criteria">[];
  scoreByKey: Map<string, Doc<"criterionScores">>;
  onEvidence: (quote: string) => void;
}) {
  const verdict = evaluation.overallVerdict;
  const failed = evaluation.failedGates ?? [];
  const nameByKey = new Map(criteria.map((c) => [c.key, c.name]));

  if (verdict === "PASS") {
    return (
      <Alert variant="success">
        <ShieldCheckIcon />
        <AlertTitle>Compliance gate — PASS</AlertTitle>
        <AlertDescription>No FDCPA / Reg F gate violations detected.</AlertDescription>
      </Alert>
    );
  }

  if (verdict === "FAIL") {
    // "What to fix next": name the exact gate(s) that sank the call and the
    // offending line, with a one-click jump to it in the transcript.
    return (
      <Alert variant="failure">
        <ShieldXIcon />
        <AlertTitle>Compliance gate — FAIL</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <span>Legally defective call — a single gate failure can&apos;t be rescued by quality.</span>
          <div className="flex flex-col gap-1.5">
            {failed.map((k) => {
              const quote = scoreByKey.get(k)?.evidenceQuotes?.[0];
              return (
                <div key={k} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-medium text-fail-foreground">
                    Sank by {nameByKey.get(k) ?? k}
                  </span>
                  {quote && (
                    <button
                      onClick={() => onEvidence(quote)}
                      className="rounded border border-evidence-border bg-evidence/60 px-1.5 py-0.5 text-left font-mono text-xs text-foreground transition hover:bg-evidence"
                      title="Jump to this line in the transcript"
                    >
                      “{quote.length > 80 ? quote.slice(0, 80) + "…" : quote}” ↗
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  // NEEDS_REVIEW splits into two very different stories — make it explicit.
  const erroredGates = criteria.filter((c) => c.isGate && scoreByKey.get(c.key)?.error);
  if (erroredGates.length > 0) {
    return (
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertTitle>Could not be scored — a gate errored</AlertTitle>
        <AlertDescription>
          The{" "}
          <span className="font-medium">{erroredGates.map((c) => c.name).join(", ")}</span> gate
          {erroredGates.length > 1 ? "s" : ""} hit a judge error, so the verdict is withheld — never
          auto-passed. Re-run the eval, or set a human gold label.
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>Compliant — but below the quality bar</AlertTitle>
      <AlertDescription>
        Every hard compliance gate passed; the weighted quality score{" "}
        <span className="font-medium">{evaluation.qualityScore}/100</span> is under the 70 bar. A
        quality judgment call, not a legal violation.
      </AlertDescription>
    </Alert>
  );
}

// ---------------------------------------------------------------------------
// Judge-vs-human agreement, scoped to ONE call.
// ---------------------------------------------------------------------------
type AgreeStatus = "agree" | "missed" | "disagree" | "none";

function agreementFor(
  score: Doc<"criterionScores"> | undefined,
  label: Doc<"humanLabels"> | undefined,
  kind: string,
): { status: AgreeStatus; judge: string; human: string; delta?: number } {
  const judge =
    score?.error || !score
      ? "—"
      : score.verdict
        ? score.verdict
        : score.rawScore !== undefined
          ? String(score.rawScore)
          : "—";
  const human = label
    ? label.verdict
      ? label.verdict
      : label.score !== undefined
        ? String(label.score)
        : "—"
    : "—";
  if (!label || !score || score.error) return { status: "none", judge, human };
  if (kind === "binary") {
    if (score.verdict === label.verdict) return { status: "agree", judge, human };
    const missed = score.verdict === "pass" && label.verdict === "fail";
    return { status: missed ? "missed" : "disagree", judge, human };
  }
  const delta = Math.abs((score.rawScore ?? 0) - (label.score ?? 0));
  return { status: delta <= 1 ? "agree" : "disagree", judge, human, delta };
}

function ValidationTab({
  detail,
  enabledCriteria,
  scoreByKey,
  labelByKey,
}: {
  detail: NonNullable<ReturnType<typeof useEvalDetail>>;
  enabledCriteria: Doc<"criteria">[];
  scoreByKey: Map<string, Doc<"criterionScores">>;
  labelByKey: Map<string, Doc<"humanLabels">>;
}) {
  const [labeling, setLabeling] = useState<Doc<"criteria"> | null>(null);

  const rows = enabledCriteria.map((c) => {
    const score = scoreByKey.get(c.key);
    const label = labelByKey.get(c.key);
    return { c, score, label, ...agreementFor(score, label, c.kind) };
  });
  const labeled = rows.filter((r) => r.status !== "none");
  const agreed = labeled.filter((r) => r.status === "agree").length;
  const missed = labeled.filter((r) => r.status === "missed").length;

  const firstCriterion = enabledCriteria[0];

  return (
    <div className="flex flex-col gap-3">
      {labeled.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ScaleIcon />
            </EmptyMedia>
            <EmptyTitle>No human gold label on this call yet</EmptyTitle>
            <EmptyDescription>
              A <span className="font-medium">gold label</span> is a human reviewer&apos;s own
              verdict on a criterion. It&apos;s what the judge is measured against — set one here and
              it flows into the <span className="font-medium">Judge validation</span> view as
              agreement, Cohen&apos;s κ, and violation recall. The judge is never trusted at scale
              until a human has confirmed it.
            </EmptyDescription>
          </EmptyHeader>
          {firstCriterion && (
            <Button onClick={() => setLabeling(firstCriterion)}>
              <PlusIcon data-icon="inline-start" />
              Set the first gold label
            </Button>
          )}
        </Empty>
      ) : (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <span className="font-medium">
                Judge matched the reviewer on {agreed} of {labeled.length} labeled criteria
              </span>{" "}
              <span className="text-muted-foreground">on this call.</span>
              {missed > 0 && (
                <span className="ml-1 text-fail-foreground">
                  {missed} missed violation{missed > 1 ? "s" : ""}.
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Criterion</TableHead>
              <TableHead>Judge</TableHead>
              <TableHead>Human gold</TableHead>
              <TableHead>Agreement</TableHead>
              <TableHead>Confidence</TableHead>
              <TableHead className="pr-4 text-right">Gold label</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ c, score, label, status, judge, human, delta }) => (
              <TableRow key={c._id}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{c.name}</span>
                    {c.isGate && <Badge variant="outline">gate</Badge>}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {score?.error ? <span className="text-fail-foreground">error</span> : judge}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {label ? human : <span className="text-muted-foreground">— not labeled</span>}
                </TableCell>
                <TableCell>
                  {status === "none" ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <AgreementBadge
                        agree={status === "agree"}
                        missedViolation={status === "missed"}
                      />
                      {delta !== undefined && delta > 0 && (
                        <span className="font-mono text-xs text-muted-foreground">Δ{delta}</span>
                      )}
                    </span>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                  {score && !score.error ? score.confidence.toFixed(2) : "—"}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  <Button variant="ghost" size="sm" onClick={() => setLabeling(c)}>
                    {label ? (
                      <PencilIcon data-icon="inline-start" />
                    ) : (
                      <PlusIcon data-icon="inline-start" />
                    )}
                    {label ? "Edit" : "Set"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <p className="text-xs text-muted-foreground">
        A reviewer&apos;s correction here becomes gold data that the{" "}
        <span className="font-medium text-foreground">Judge validation</span> view aggregates into
        Cohen&apos;s κ and violation recall — closing the loop on the judge.
      </p>

      <Dialog open={labeling !== null} onOpenChange={(o) => !o && setLabeling(null)}>
        {labeling && (
          <SetLabelDialog
            criterion={labeling}
            transcriptId={detail.transcript!._id}
            existing={labelByKey.get(labeling.key)}
            onClose={() => setLabeling(null)}
          />
        )}
      </Dialog>
    </div>
  );
}

function SetLabelDialog({
  criterion,
  transcriptId,
  existing,
  onClose,
}: {
  criterion: Doc<"criteria">;
  transcriptId: Id<"transcripts">;
  existing?: Doc<"humanLabels">;
  onClose: () => void;
}) {
  const setLabel = useMutation(api.humanLabels.set);
  const isBinary = criterion.kind === "binary";
  const [verdict, setVerdict] = useState<"pass" | "fail" | undefined>(existing?.verdict);
  const [score, setScore] = useState<string>(
    existing?.score !== undefined ? String(existing.score) : "",
  );
  const [note, setNote] = useState(existing?.note ?? "");

  async function save() {
    if (isBinary && !verdict) {
      toast.error("Pick pass or fail.");
      return;
    }
    if (!isBinary && score.trim() === "") {
      toast.error("Enter a score.");
      return;
    }
    await setLabel({
      transcriptId,
      criterionKey: criterion.key,
      verdict: isBinary ? verdict : undefined,
      score: isBinary ? undefined : Number(score),
      note: note.trim(),
      labeler: "reviewer",
    });
    toast.success(`Gold label saved for "${criterion.name}".`);
    onClose();
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Gold label · {criterion.name}</DialogTitle>
        <DialogDescription>
          Your verdict as the human reviewer. This is the ground truth the judge is measured against.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        {isBinary ? (
          <Field>
            <FieldLabel>Verdict</FieldLabel>
            <div className="flex gap-2">
              <Button
                variant={verdict === "pass" ? "default" : "outline"}
                onClick={() => setVerdict("pass")}
              >
                <CheckIcon data-icon="inline-start" />
                Pass
              </Button>
              <Button
                variant={verdict === "fail" ? "destructive" : "outline"}
                onClick={() => setVerdict("fail")}
              >
                <ShieldXIcon data-icon="inline-start" />
                Fail (violation)
              </Button>
            </div>
          </Field>
        ) : (
          <Field>
            <FieldLabel htmlFor="gl-score">
              Score ({criterion.kind === "rubric" ? "0–5" : "1–5"})
            </FieldLabel>
            <Input
              id="gl-score"
              value={score}
              onChange={(e) => setScore(e.target.value)}
              inputMode="numeric"
              className="w-24 font-mono"
            />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="gl-note">Note (justification)</FieldLabel>
          <Textarea
            id="gl-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Why this verdict — the line or rule that decides it."
          />
        </Field>
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline">Cancel</Button>} />
        <Button onClick={() => void save()}>Save gold label</Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ---------------------------------------------------------------------------
// Scorecard: transcript + per-criterion accordion
// ---------------------------------------------------------------------------
function CriterionPanel({
  criterion,
  score,
  label,
  onEvidence,
}: {
  criterion: Doc<"criteria">;
  score?: Doc<"criterionScores">;
  label?: Doc<"humanLabels">;
  onEvidence: (quote: string) => void;
}) {
  const human = label
    ? label.verdict
      ? label.verdict.toUpperCase()
      : label.score !== undefined
        ? String(label.score)
        : null
    : null;

  return (
    <AccordionItem value={criterion.key}>
      <AccordionTrigger className="hover:no-underline">
        <div className="flex w-full items-center gap-2 pr-2">
          <span className="font-medium">{criterion.name}</span>
          {criterion.isGate && <Badge variant="outline">gate</Badge>}
          <div className="ml-auto flex items-center gap-2">
            {score && !score.error && <ConfidenceBadge value={score.confidence} />}
            {!score ? (
              <span className="text-xs text-muted-foreground">scoring…</span>
            ) : score.error ? (
              <Badge variant="warn">
                <TriangleAlertIcon data-icon="inline-start" />
                judge error
              </Badge>
            ) : score.verdict ? (
              <VerdictBadge verdict={score.verdict} />
            ) : (
              <span className="font-mono text-sm tabular-nums">
                {score.rawScore}
                <span className="text-muted-foreground">/5</span>
              </span>
            )}
          </div>
        </div>
      </AccordionTrigger>
      <AccordionContent>
        <div className="flex flex-col gap-2.5 pr-1">
          <p className="text-xs text-muted-foreground">{criterion.description}</p>
          {score && !score.verdict && !score.error && (
            <ScoreMeter
              value={score.normalizedScore}
              tone={
                score.normalizedScore >= 0.6
                  ? "pass"
                  : score.normalizedScore >= 0.4
                    ? "warn"
                    : "fail"
              }
            />
          )}
          {score?.error ? (
            <p className="text-sm text-fail-foreground">{score.error}</p>
          ) : score ? (
            <p className="text-sm leading-relaxed text-foreground">{score.rationale}</p>
          ) : (
            <Skeleton className="h-12 w-full" />
          )}
          {score && score.evidenceQuotes.length > 0 && (
            <div className="flex flex-col gap-1">
              {score.evidenceQuotes.map((q, i) => (
                <button
                  key={i}
                  onClick={() => onEvidence(q)}
                  className="rounded-md border border-evidence-border bg-evidence/60 px-2 py-1 text-left font-mono text-xs text-foreground transition hover:bg-evidence"
                  title="Jump to this line in the transcript"
                >
                  “{q}” ↗
                </button>
              ))}
            </div>
          )}
          {score && !score.error && human && (
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>
                human gold label <span className="font-mono text-foreground">{human}</span>
              </span>
            </div>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

function TranscriptPane({
  turns,
  turnRefs,
  flashIdx,
}: {
  turns: Turn[];
  turnRefs: RefObject<Record<number, HTMLDivElement | null>>;
  flashIdx: number | null;
}) {
  return (
    <Card className="lg:sticky lg:top-2 lg:self-start">
      <CardContent className="px-0">
        <div className="px-4 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Transcript
        </div>
        <ScrollArea className="h-[calc(100vh-280px)] px-4">
          <div className="flex flex-col gap-2.5">
            {turns.map((t) => (
              <div
                key={t.idx}
                ref={(el) => {
                  turnRefs.current[t.idx] = el;
                }}
                className={cn(
                  "rounded-md px-1",
                  flashIdx === t.idx && "evidence-flash",
                )}
              >
                <div
                  className={cn(
                    "text-xs font-medium tracking-wide uppercase",
                    t.role === "agent"
                      ? "text-primary"
                      : t.role === "consumer"
                        ? "text-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  {t.role}
                </div>
                <div className="font-mono text-sm leading-relaxed text-foreground">{t.text}</div>
              </div>
            ))}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

// Small typed wrapper so child components can reference the detail shape.
function useEvalDetail(evaluationId: Id<"evaluations">) {
  return useQuery(api.evaluations.getDetail, { evaluationId });
}

export function EvaluationView({
  evaluationId,
  navigate,
}: {
  evaluationId: Id<"evaluations">;
  navigate: (v: View) => void;
}) {
  const detail = useEvalDetail(evaluationId);
  const start = useMutation(api.evaluations.start);
  const turnRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [flashIdx, setFlashIdx] = useState<number | null>(null);
  const [tab, setTab] = useState("scorecard");

  const turns = detail?.transcript ? parseTurns(detail.transcript.rawText) : [];

  if (detail === undefined) {
    return (
      <div className="flex flex-col gap-4 px-8 py-6">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-16" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (detail === null || !detail.evaluation || !detail.transcript) {
    return <div className="px-8 py-6 text-sm text-muted-foreground">Evaluation not found.</div>;
  }

  const { evaluation, transcript, scores, checks, criteria, humanLabels } = detail;
  const scoreByKey = new Map(scores.map((s) => [s.criterionKey, s]));
  const labelByKey = new Map(humanLabels.map((l) => [l.criterionKey, l]));
  const enabledCriteria = criteria.filter((c) => c.enabled);
  const running = evaluation.status === "running" || evaluation.status === "queued";

  // Open gate-failing / errored criteria by default so failures aren't hidden.
  const defaultOpen = enabledCriteria
    .filter((c) => {
      const s = scoreByKey.get(c.key);
      return s && (s.error || (c.isGate && s.verdict === "fail"));
    })
    .map((c) => c.key);

  function jumpToEvidence(quote: string) {
    setTab("scorecard");
    const needle = quote.slice(0, 30).toLowerCase();
    const turn = turns.find((t) => t.text.toLowerCase().includes(needle));
    if (!turn) return;
    requestAnimationFrame(() => {
      const el = turnRefs.current[turn.idx];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFlashIdx(turn.idx);
        window.setTimeout(() => setFlashIdx(null), 1600);
      }
    });
  }

  return (
    <div className="px-8 py-6">
      <header className="mb-4 flex items-center justify-between gap-4">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink
                render={
                  <button
                    type="button"
                    className="cursor-pointer"
                    onClick={() => navigate({ name: "transcripts" })}
                  />
                }
              >
                Transcripts
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{transcript.title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <Button
          variant="outline"
          disabled={running}
          onClick={() =>
            void start({ transcriptId: transcript._id }).then((id) => {
              toast.message("Re-running evaluation…");
              navigate({ name: "evaluation", evaluationId: id });
            })
          }
        >
          <RotateCwIcon data-icon="inline-start" />
          Re-run eval
        </Button>
      </header>

      {running ? (
        <Alert>
          <RotateCwIcon className="animate-spin" />
          <AlertTitle>Judging each criterion…</AlertTitle>
          <AlertDescription>Results stream in below as they complete.</AlertDescription>
        </Alert>
      ) : evaluation.status === "failed" ? (
        <Alert variant="failure">
          <ShieldXIcon />
          <AlertTitle>Run failed</AlertTitle>
          <AlertDescription>{evaluation.error}</AlertDescription>
        </Alert>
      ) : (
        <GateBanner
          evaluation={evaluation}
          criteria={enabledCriteria}
          scoreByKey={scoreByKey}
          onEvidence={jumpToEvidence}
        />
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {isIncompleteTranscript(transcript.rawText) && (
          <span className="flex items-center gap-1.5">
            <IncompleteBadge />
            <span>{turnStats(transcript.rawText).total} turns — scores below are unreliable</span>
          </span>
        )}
        {evaluation.qualityScore !== undefined && (
          <span>
            Quality score{" "}
            <span className="font-mono text-base text-foreground">{evaluation.qualityScore}</span>
            /100
          </span>
        )}
        <span>
          Judge <span className="font-mono text-foreground">{evaluation.judgeModel}</span>
        </span>
        <span>temperature 0</span>
        <span>run {relativeTime(evaluation.completedAt ?? evaluation.startedAt)}</span>
        {checks.map((c) => (
          <Tooltip key={c._id}>
            <TooltipTrigger
              render={<button type="button" className="cursor-default" aria-label={c.key} />}
            >
              <Badge variant={c.passed ? "pass" : "fail"}>
                {c.passed ? (
                  <CheckIcon data-icon="inline-start" />
                ) : (
                  <ShieldXIcon data-icon="inline-start" />
                )}
                <span className="font-mono">{c.key}</span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{c.detail}</TooltipContent>
          </Tooltip>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-4">
        <TabsList>
          <TabsTrigger value="scorecard">Scorecard</TabsTrigger>
          <TabsTrigger value="validation">
            Judge vs human
            {humanLabels.length > 0 && (
              <Badge variant="secondary" className="ml-1">
                {humanLabels.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="scorecard">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_3fr]">
            <TranscriptPane turns={turns} turnRefs={turnRefs} flashIdx={flashIdx} />
            <Card className="py-0">
              <CardContent className="px-2">
                <Accordion multiple defaultValue={defaultOpen} className="px-2">
                  {enabledCriteria.map((c) => (
                    <CriterionPanel
                      key={c._id}
                      criterion={c}
                      score={scoreByKey.get(c.key)}
                      label={labelByKey.get(c.key)}
                      onEvidence={jumpToEvidence}
                    />
                  ))}
                </Accordion>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="validation">
          <ValidationTab
            detail={detail}
            enabledCriteria={enabledCriteria}
            scoreByKey={scoreByKey}
            labelByKey={labelByKey}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
