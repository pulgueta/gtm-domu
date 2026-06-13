import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  DatabaseIcon,
  PlusIcon,
  RotateCwIcon,
  Trash2Icon,
  PlayIcon,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { View } from "../App";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { IncompleteBadge, OverallVerdictBadge, ScoreMeter } from "@/components/widgets";
import { isIncompleteTranscript, relativeTime, sourceLabel } from "../lib/format";

function StatusDot({ status }: { status?: string }) {
  if (!status) return <span className="text-muted-foreground">not run</span>;
  const map: Record<string, { color: string; label: string }> = {
    queued: { color: "bg-muted-foreground", label: "queued" },
    running: { color: "bg-primary animate-pulse", label: "running" },
    completed: { color: "bg-pass", label: "scored" },
    failed: { color: "bg-fail", label: "error" },
  };
  const s = map[status] ?? map.queued;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-1.5 rounded-full", s.color)} aria-hidden />
      {s.label}
    </span>
  );
}

function ImportDialog() {
  const create = useMutation(api.transcripts.create);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [rawText, setRawText] = useState("");
  const [callTimestamp, setCallTimestamp] = useState("");
  const [accountJson, setAccountJson] = useState("");
  const [error, setError] = useState<string | null>(null);

  const turnCount = rawText.split(/\r?\n/).filter((l) => /^[A-Za-z]+\s*:/.test(l.trim())).length;

  function reset() {
    setTitle("");
    setRawText("");
    setCallTimestamp("");
    setAccountJson("");
    setError(null);
  }

  async function submit() {
    setError(null);
    let accountContext: Record<string, unknown> | undefined;
    if (accountJson.trim()) {
      try {
        accountContext = JSON.parse(accountJson);
      } catch {
        setError("Account ground-truth must be valid JSON (or left blank).");
        return;
      }
    }
    if (!rawText.trim()) {
      setError("Paste a transcript first.");
      return;
    }
    await create({
      title: title.trim() || "Untitled transcript",
      source: "manual",
      rawText: rawText.trim(),
      callTimestamp: callTimestamp.trim() || undefined,
      accountContext,
    });
    toast.success("Transcript imported.");
    reset();
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button>
            <PlusIcon data-icon="inline-start" />
            Import transcript
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import a transcript</DialogTitle>
          <DialogDescription>
            Paste a role-tagged collections call. Optional metadata powers the deterministic
            call-time and hallucination checks.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="t-title">Title</FieldLabel>
            <Input
              id="t-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. After-hours dispute call"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="t-text">Transcript ({turnCount} turns)</FieldLabel>
            <Textarea
              id="t-text"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={7}
              placeholder={"Agent: Hello, may I speak with…\nConsumer: This is…"}
              className="font-mono text-xs"
            />
            <FieldDescription>
              One turn per line, prefixed <code className="font-mono">Agent:</code> /{" "}
              <code className="font-mono">Consumer:</code>.
            </FieldDescription>
          </Field>
          <Field orientation="responsive">
            <Field>
              <FieldLabel htmlFor="t-ts">Call timestamp (ISO)</FieldLabel>
              <Input
                id="t-ts"
                value={callTimestamp}
                onChange={(e) => setCallTimestamp(e.target.value)}
                placeholder="2026-06-13T21:47:00-05:00"
                className="font-mono text-xs"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="t-acct">Account ground truth (JSON)</FieldLabel>
              <Input
                id="t-acct"
                value={accountJson}
                onChange={(e) => setAccountJson(e.target.value)}
                placeholder='{"creditor":"…","balance":1425}'
                className="font-mono text-xs"
              />
            </Field>
          </Field>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </FieldGroup>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <Button onClick={() => void submit()}>Add transcript</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TranscriptsView({ navigate }: { navigate: (v: View) => void }) {
  const transcripts = useQuery(api.transcripts.list);
  const start = useMutation(api.evaluations.start);
  const seed = useMutation(api.seed.seed);
  const remove = useMutation(api.transcripts.remove);
  const [busy, setBusy] = useState<string | null>(null);

  function loadSample() {
    const realCount = (transcripts ?? []).filter((t) => t.source !== "synthetic").length;
    if (
      realCount > 0 &&
      !window.confirm(
        `Reset the sample transcripts and rubric to defaults?\n\nYour ${realCount} real (Vapi / imported) call${realCount > 1 ? "s are" : " is"} kept.`,
      )
    )
      return;
    toast.promise(seed({}), {
      loading: "Resetting sample data…",
      success: "Sample data reset — your real calls were kept.",
      error: "Could not load sample data.",
    });
  }

  async function runEval(transcriptId: Id<"transcripts">) {
    setBusy(transcriptId);
    try {
      const evaluationId = await start({ transcriptId });
      navigate({ name: "evaluation", evaluationId });
    } finally {
      setBusy(null);
    }
  }

  async function del(id: Id<"transcripts">, title: string) {
    if (!window.confirm(`Delete "${title}" and its evaluations? This cannot be undone.`)) return;
    await remove({ id });
    toast.success("Transcript deleted.");
  }

  const summary = transcripts
    ? (() => {
        const done = transcripts.filter((t) => t.latestEvaluation?.status === "completed");
        // Incomplete calls aren't real fails — keep them out of the fail count + average.
        const scorable = done.filter((t) => !isIncompleteTranscript(t.rawText));
        const fails = scorable.filter((t) => t.latestEvaluation?.overallVerdict === "FAIL").length;
        const q = scorable.filter((t) => t.latestEvaluation?.qualityScore !== undefined);
        const avg =
          q.length > 0
            ? Math.round(
                q.reduce((a, t) => a + (t.latestEvaluation?.qualityScore ?? 0), 0) / q.length,
              )
            : null;
        return { done: done.length, fails, avg };
      })()
    : null;

  return (
    <div className="px-8 py-6">
      <header className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-xl font-semibold">Transcripts</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {summary && summary.done > 0 ? (
              <>
                {summary.done} evaluated · {summary.fails} failed a compliance gate
                {summary.avg !== null && <> · avg quality {summary.avg}</>}
              </>
            ) : (
              "Score a collections-call transcript against your criteria."
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void loadSample()}>
            <DatabaseIcon data-icon="inline-start" />
            Load sample data
          </Button>
          <ImportDialog />
        </div>
      </header>

      {transcripts === undefined ? (
        <Card>
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        </Card>
      ) : transcripts.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <DatabaseIcon />
            </EmptyMedia>
            <EmptyTitle>No transcripts yet</EmptyTitle>
            <EmptyDescription>
              Paste a collections-call transcript, or load the bundled sample set (2 clean calls + 4
              with distinct FDCPA violations, each with human gold labels).
            </EmptyDescription>
          </EmptyHeader>
          <div className="flex gap-2">
            <Button onClick={() => void loadSample()}>
              <DatabaseIcon data-icon="inline-start" />
              Load sample data
            </Button>
            <ImportDialog />
          </div>
        </Empty>
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Title</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Gate</TableHead>
                <TableHead>Quality</TableHead>
                <TableHead>Criteria</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead className="pr-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transcripts.map((t) => {
                const ev = t.latestEvaluation;
                const incomplete = isIncompleteTranscript(t.rawText);
                const isFail = ev?.overallVerdict === "FAIL" && !incomplete;
                return (
                  <TableRow
                    key={t._id}
                    className={cn(incomplete ? "bg-muted/40" : isFail && "bg-fail/[0.04]")}
                  >
                    <TableCell className="max-w-[24rem] pl-4 whitespace-normal">
                      <button
                        className="text-left font-medium hover:text-primary hover:underline disabled:no-underline disabled:hover:text-foreground"
                        disabled={!ev}
                        onClick={() => ev && navigate({ name: "evaluation", evaluationId: ev._id })}
                      >
                        {t.title}
                      </button>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{sourceLabel(t.source)}</TableCell>
                    <TableCell>
                      <StatusDot status={ev?.status} />
                    </TableCell>
                    <TableCell>
                      {incomplete ? (
                        <IncompleteBadge />
                      ) : ev?.status === "completed" ? (
                        <OverallVerdictBadge verdict={ev.overallVerdict} />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {ev?.status === "completed" && ev.qualityScore !== undefined && !incomplete ? (
                        <div className="flex w-24 items-center gap-2">
                          <ScoreMeter
                            value={ev.qualityScore / 100}
                            tone={ev.qualityScore >= 70 ? "pass" : "warn"}
                          />
                          <span className="font-mono text-xs tabular-nums">{ev.qualityScore}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                      {t.criteriaPassCount
                        ? `${t.criteriaPassCount.passed}/${t.criteriaPassCount.total}`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {relativeTime(ev?.completedAt ?? ev?.startedAt)}
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void runEval(t._id)}
                          disabled={busy === t._id || ev?.status === "running"}
                        >
                          {ev ? (
                            <RotateCwIcon data-icon="inline-start" />
                          ) : (
                            <PlayIcon data-icon="inline-start" />
                          )}
                          {busy === t._id ? "Starting…" : ev ? "Re-run" : "Run"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => void del(t._id, t.title)}
                          title="Delete transcript"
                          aria-label={`Delete ${t.title}`}
                        >
                          <Trash2Icon />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
