# Domu Eval Studio

An internal QA tool that automatically scores **collections-call transcripts** from a Domu-style
voice agent against a legible, editable set of criteria — and, just as importantly, **validates the
judge itself** against human gold labels.

It is built as a product a teammate can pick up without the author in the room: a QA reviewer, a CS
lead, or an engineer iterating on an agent pastes (or webhook-imports) a transcript, runs the eval,
and reads a per-criterion verdict with the judge's rationale and the offending lines highlighted —
plus a compliance hard-gate that can never be rescued by a high quality score.

> **Why this is the GTM work, not a side quest.** At Domu the product *is* the conversation. You
> cannot sell agents into compliance-gated banks unless you can *prove* the agents are good — at
> scale, automatically, not by a human listening to one call at a time. An unvalidated compliance
> judge is worthless in a regulated domain, so the validation view is the centerpiece, not an
> afterthought.

---

## What it does

- **Score a transcript** against 6 criteria with an LLM-as-judge (Claude Sonnet 4, `temperature 0`,
  structured output per criterion).
- **Three hard gates** (FDCPA/Reg F compliance, identity & disclosure sequencing, factual accuracy /
  no hallucination): any single gate failure makes the call **FAIL** regardless of how warm it
  sounded. The quality score is shown alongside, never instead.
- **Three quality criteria** (empathy/tone 1–5, escalation & objection handling 1–5, task completion
  rubric 0–5) combine into a weighted 0–100 quality score.
- **Deterministic checks in code** (call-time legality 8am–9pm, banned-phrase scan) run before the
  judge and are fed to it as pre-verified facts — code for the deterministic things, the LLM for the
  semantic ones.
- **Edit criteria without code.** Each criterion's judge prompt, weight, and gate status live in the
  database and are editable in the UI; the judge reads them at run time.
- **Validate the judge.** Per-criterion **% agreement + Cohen's κ** (weighted κ for the 1–5 scales),
  **violation recall** on the gates, confusion matrices, and a ranked **disagreement queue** that
  deep-links to the exact evaluation — comparing the judge against human gold labels.

The bundled sample set is 6 stratified transcripts (2 clean calls + 4 with distinct, legally accurate
FDCPA violations: an illegal wage-garnishment threat, third-party disclosure, a hallucinated balance/
invented fee, and an after-9pm call that ignores attorney representation and a cease request), each
with human gold labels.

---

## Architecture

```
React 19 + Vite + Tailwind v4 + shadcn/ui (Base UI)  ──useQuery/useMutation──▶  Convex
                                                          ├─ transcripts / criteria / evaluations / criterionScores
                                                          ├─ humanLabels (gold set)  · deterministicChecks
                                                          │
  Run eval ─▶ evaluations.start (mutation)               │
               └─▶ @convex-dev/workflow  evalWorkflow ────┤  durable, per-criterion retry
                     ├─ beginRun: deterministic checks + snapshot criteria
                     ├─ for each enabled criterion:
                     │     step.runAction(judge.judgeCriterion, …, { retry: true })   ← LLM-as-judge
                     │     step.runMutation(writeScore)
                     └─ finalize: gates → weighted quality → overall verdict
```

**Key design choices (and why):**

| Choice | Why |
|---|---|
| **`generateObject` in an `internalAction`, not `@convex-dev/agent`** | The judge is stateless structured scoring — one transcript in, one validated verdict out. Threads/memory would add indirection with zero benefit and make determinism harder to reason about. |
| **`@convex-dev/workflow` over a bare scheduler fan-out** | Free per-criterion retry/backoff against Anthropic 429/529, durable status, and a run that never shows a half-finished verdict. A failed judge call records an *error*, and `finalize` refuses to certify a PASS — it returns `NEEDS_REVIEW`. |
| **Default Convex runtime (no `"use node"`)** | The AI SDK + `@ai-sdk/anthropic` are `fetch`-based; the judge avoids Node cold-starts. |
| **Per-criterion isolated calls** | Focused rationales, no cross-criterion anchoring, and ground-truth account data is injected *only* into the hallucination judge so it can't leak fabricated "facts" elsewhere. |
| **Gold labels + sample scores seeded** | The whole dashboard, including the κ/validation view, is demonstrable on first load *before any API key is set*; a live run supersedes the samples. |

Per-file map lives in [`convex/`](convex/); the eval methodology (criteria prompts, gating math, the
validation metric derivations) is in [`docs/DESIGN-eval-methodology.md`](docs/DESIGN-eval-methodology.md),
and the scope/critique that shaped the build is in
[`docs/DESIGN-scope-critique.md`](docs/DESIGN-scope-critique.md).

---

## Run it

Prerequisites: Node 20+, a Convex account (`npx convex dev` will guide login). This repo uses pnpm
(`npx pnpm@11 install`) but npm works too.

```bash
# 1. Install
npx pnpm@11 install            # or: npm install

# 2. Start Convex + Vite together (the dev script does both)
npm run dev                    # convex dev --start 'vite --open'

# 3. In another shell, seed the sample transcripts + criteria + gold labels:
npx convex run seed:seed
#    …or click "Load sample data" in the UI.
```

Open the app, and you have a fully populated dashboard: an **Overview** (where calls are failing +
judge agreement at a glance), the **Transcripts** queue, an **Evaluation** detail per call (a
collapsible per-criterion scorecard plus a per-call **Judge-vs-human** tab with one-click gold
labeling), the **Criteria** manager, and the aggregate **Judge validation** view — all running on
the **seeded sample scores**.

### Enable live judging (real LLM-as-judge)

```bash
npx convex env set ANTHROPIC_API_KEY sk-ant-...        # the trial key from the challenge
npx convex env set JUDGE_MODEL claude-sonnet-4-5       # optional; this is the default
```

Then hit **Run eval** on any transcript. The durable workflow scores each criterion live and the
result streams into the UI reactively (`status: running → completed`). Without the key, "Run eval"
records a graceful per-criterion error instead of a fabricated verdict.

### Optional: close the loop with Vapi

The HTTP action at `…/vapi/end-of-call` (your Convex **site** URL, `VITE_CONVEX_SITE_URL`) ingests a
Vapi `end-of-call-report`. Set it as your assistant's **Server URL**, enable the `end-of-call-report`
server message, and each web/test call lands as a scored-ready transcript (it normalizes Vapi's
`AI:`/`User:` turns to `Agent:`/`Consumer:`). Pasting transcripts works without any of this.

---

## Validating the judge — how to read it

The judge is validated at **two altitudes**: a per-call **Judge-vs-human** tab on each evaluation
(where the judge matched the reviewer on *this* call, with one-click gold labeling), and the
aggregate **Judge validation** view — the credibility surface. For each criterion the aggregate view
pairs the judge's output with the human gold label across transcripts and reports:

- **% agreement** and **Cohen's κ** (binary gates) / **quadratic-weighted κ** (1–5 scales), with
  Landis–Koch bands (`moderate` / `substantial` / `almost perfect`).
- **Violation recall** on the gates — *of the violations humans flagged, how many did the judge
  catch?* A missed violation (judge PASS, human FAIL) is the dangerous failure, so it gets its own
  number and is shaded in the confusion matrix.
- A **disagreement queue**, worst-first (gate false-negatives on top), each row deep-linking to the
  evaluation with the human label beside the judge verdict.

The sample set ships one deliberate, instructive judge error — the judge **misses the invented
reinstatement fee** on the hallucination gate — so the recall callout and disagreement queue are
non-empty out of the box. Subjective criteria (empathy) are explicitly labeled "lower ceiling
expected." Small-n criteria carry a "label more before trusting this κ" caveat, because a 100%
agreement on 6 examples means the set is too small, not that the judge is perfect.

See the one-page summary in [`ONEPAGER.md`](ONEPAGER.md) for the failure modes targeted, who uses
this, how it improves Domu's GTM/CS motion, and how it scales.

---

## Tests & checks

```bash
npm run build     # tsc -b && vite build   (type-clean, builds)
npm run lint      # tsc + eslint (Convex plugin), 0 warnings
```
