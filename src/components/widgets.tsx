import type { ReactNode } from "react";
import {
  CheckIcon,
  ShieldXIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  InfoIcon,
  CircleDashedIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { confidenceBand } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// App-specific composites built on the shadcn (Base UI) primitives + the
// compliance-semantic tokens. State is always icon + color + text, never hue
// alone — this is a compliance tool used by color-blind reviewers too.
// ---------------------------------------------------------------------------

export type Tone = "pass" | "warn" | "fail" | "brand" | "neutral";

const toneText: Record<Tone, string> = {
  pass: "text-pass-foreground",
  warn: "text-warn-foreground",
  fail: "text-fail-foreground",
  brand: "text-primary",
  neutral: "text-foreground",
};

const toneMeter: Record<Tone, string> = {
  pass: "bg-pass",
  warn: "bg-warn",
  fail: "bg-fail",
  brand: "bg-primary",
  neutral: "bg-muted-foreground",
};

/** Binary criterion verdict. */
export function VerdictBadge({ verdict }: { verdict: "pass" | "fail" }) {
  return verdict === "pass" ? (
    <Badge variant="pass">
      <CheckIcon data-icon="inline-start" />
      Pass
    </Badge>
  ) : (
    <Badge variant="fail">
      <ShieldXIcon data-icon="inline-start" />
      Fail
    </Badge>
  );
}

/** Overall evaluation verdict: PASS / NEEDS_REVIEW / FAIL. */
export function OverallVerdictBadge({
  verdict,
}: {
  verdict?: "PASS" | "NEEDS_REVIEW" | "FAIL";
}) {
  if (verdict === "PASS")
    return (
      <Badge variant="pass">
        <ShieldCheckIcon data-icon="inline-start" />
        Pass
      </Badge>
    );
  if (verdict === "FAIL")
    return (
      <Badge variant="fail">
        <ShieldXIcon data-icon="inline-start" />
        Fail
      </Badge>
    );
  if (verdict === "NEEDS_REVIEW")
    return (
      <Badge variant="warn">
        <TriangleAlertIcon data-icon="inline-start" />
        Review
      </Badge>
    );
  return <span className="text-muted-foreground">—</span>;
}

/** Thin horizontal meter for normalized / scaled scores (0–1). */
export function ScoreMeter({
  value,
  tone = "brand",
  className,
}: {
  value: number;
  tone?: Tone;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-muted",
        className,
      )}
      role="meter"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn("h-full rounded-full transition-[width]", toneMeter[tone])}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Compact metric tile used across Overview + Validation. */
export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
  info,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  info?: ReactNode;
}) {
  return (
    <Card size="sm" className="gap-0">
      <CardContent className="flex flex-col gap-1">
        <div className="flex items-center gap-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {label}
          {info && <InfoHint>{info}</InfoHint>}
        </div>
        <div className={cn("font-mono text-2xl tabular-nums", toneText[tone])}>
          {value}
        </div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

const bandTone: Record<string, Tone> = {
  "almost perfect": "pass",
  substantial: "pass",
  moderate: "warn",
  fair: "fail",
  slight: "fail",
  poor: "fail",
  "n/a": "neutral",
};

/** Landis–Koch agreement band as a chip. */
export function KappaBandBadge({ band }: { band: string }) {
  const tone = bandTone[band] ?? "neutral";
  const variant = tone === "pass" ? "pass" : tone === "warn" ? "warn" : tone === "fail" ? "fail" : "secondary";
  return <Badge variant={variant}>{band}</Badge>;
}

/** Agree / disagree chip for a single judge-vs-human comparison. */
export function AgreementBadge({
  agree,
  missedViolation,
}: {
  agree: boolean;
  missedViolation?: boolean;
}) {
  if (agree)
    return (
      <Badge variant="pass">
        <CheckIcon data-icon="inline-start" />
        Agrees
      </Badge>
    );
  if (missedViolation)
    return (
      <Badge variant="fail">
        <ShieldXIcon data-icon="inline-start" />
        Missed violation
      </Badge>
    );
  return (
    <Badge variant="warn">
      <TriangleAlertIcon data-icon="inline-start" />
      Disagrees
    </Badge>
  );
}

/** Judge self-reported confidence as a labelled chip (text + colour, not hue alone). */
export function ConfidenceBadge({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const { label, tone } = confidenceBand(value);
  const variant = tone === "pass" ? "pass" : tone === "warn" ? "warn" : "fail";
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn("inline-flex", className)} />}>
        <Badge variant={variant} className="font-normal">
          <span className="font-mono tabular-nums">{value.toFixed(2)}</span>
          <span className="text-[0.7rem] opacity-80">{label}</span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-pretty">
        How sure the judge was about this verdict (0–1). Low confidence means the judge itself
        flagged this call as a coin-flip — treat the score as provisional and worth a human look.
      </TooltipContent>
    </Tooltip>
  );
}

/** Marks a call too short/cut-off to score meaningfully — noise, not a real failure. */
export function IncompleteBadge({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn("inline-flex", className)} />}>
        <Badge variant="outline" className="text-muted-foreground">
          <CircleDashedIcon data-icon="inline-start" />
          Incomplete
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-pretty">
        The call dropped or was cut off before a real conversation happened, so its scores are
        unreliable. Excluded from the headline pass-rate and quality average.
      </TooltipContent>
    </Tooltip>
  );
}

/** Small info tooltip trigger for explaining a metric (κ, recall, gate…). */
export function InfoHint({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label="More information"
            className={cn(
              "inline-flex text-muted-foreground transition-colors hover:text-foreground",
              className,
            )}
          />
        }
      >
        <InfoIcon className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-pretty">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}
