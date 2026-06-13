All load-bearing claims verified: `{retry:true}`, `{inline:true}`, `vWorkflowId`/`vResultValidator` exports, `fetch()` works in default runtime (no `"use node"`), and the agent component IS in convex.config.ts as `app.use(workfllow)` (the typo'd var). I have what I need.

---

# Staff Review — Domu Eval Studio (4-hour take-home)

Bottom line: the backend + eval docs are **strong and mostly correct** (I verified the workflow API, runtime, and deps against `node_modules` — they hold). The UI and synthetic-data docs are **over-scoped for 4 hours**. The single biggest risk is not correctness, it's that you'll spend the budget building features the brief doesn't grade and ship something that *doesn't run end-to-end*. Cut hard.

## 1. SCOPE CREEP / OVER-ENGINEERING (cut these)

**Backend / schema**
- **`transcriptTurns` table — CUT.** Premature. `rawText` is the judge's input; turn-splitting is a UI nicety. The "unbounded rawText" worry is theoretical for synthetic + Vapi transcripts. Parse turns client-side from `rawText` for the transcript pane. Removing this table also removes cascade-delete complexity.
- **`http.ts` Vapi webhook — CUT (or stub).** The brief is "paste a transcript and score it." A public HTTP endpoint with shared-secret auth + idempotency is a whole sub-feature with zero grading weight here. `source: "vapi"` can stay as an enum value; the ingestion path is out of scope. The doc even lists it "last (optional bonus)" — treat it as cut.
- **`@convex-dev/agent` — leave installed, unused.** The backend doc is right to reject it. Don't remove it (removing a configured component means a `convex.config` change + redeploy for no benefit). Just don't import it.
- **`resolution_quality` criterion (#7) — CUT entirely**, not "seed disabled." It overlaps `task_completion` by the doc's own admission. 6 criteria is already at the top of the brief's "5-7."
- **`criteriaVersionSnapshot` / `version` bump-on-prompt-change — SIMPLIFY.** Keep a single `updatedAt`. Full reproducibility snapshots are not graded and add write-path complexity.
- **`confidence` self-report — KEEP** (cheap, one schema field, genuinely useful for the disagreement queue). This is the one "extra" worth keeping.

**Eval doc**
- **Quadratic-weighted kappa + Spearman ρ + per-item kappa — SIMPLIFY to ONE metric per type.** Ship: % agreement + Cohen's κ for binary gates (with recall on the `fail` class), and % exact/adjacent agreement for scales. Weighted-κ is *nice* but you have ~30 labels — the estimate is noisy regardless, and three correlation metrics is rigor-theater. Pick the gate κ + recall as the centerpiece; mention weighted-κ as "future."
- **`deterministicChecks` table — KEEP but minimal.** Call-time legality (8pm–9pm) + a banned-phrase regex is genuinely the right "code-checks-for-deterministic-things" story the brief wants. Don't build the "7-in-7 frequency" or "third-party-disclosure heuristic" — you have single transcripts, not call histories. Two checks, one table.

**UI doc — this is the worst offender for scope**
- **CUT the bespoke OKLCH token system, `@fontsource` Inter+JetBrains Mono, Compact density toggle, drawer focus-trap, `aria-live` regions, reduced-motion guards, evidence "jump-to-turn ring-flash."** This is a *4-hour internal tool*, not a design-system deliverable. The 80-line `@theme` block alone is an afternoon. Use Tailwind defaults + system font + a handful of semantic classes. Keep ONLY: pass/warn/fail badges with icon+text (color-blind safety is cheap and correct), and the gate banner.
- **CUT `hash` routing sync, `Drawer`, `Toast`, `Skeleton`, generic `DataTable` with sortable `aria-sort` headers.** `useState` view switch + plain tables + Convex reactivity (status flips live for free) covers it.
- **The "build the gold set in-product via Agree/Disagree per card" — DEFER.** Nice idea, but the gold labels should be **seeded** so the Validation view has numbers on first load. Adding the in-UI labeling write-path is bonus, not core.

## 2. CORRECTNESS RISKS

**Verified OK (don't re-litigate):**
- `@convex-dev/workflow@0.4.4` API: `WorkflowManager(components.workflow)`, `step.runAction(ref,args,{retry:true})`, `step.runMutation(...,{inline:true})`, `vWorkflowId`/`vResultValidator` exports — **all confirmed** in the installed `dist` + README.
- **No `"use node"` for the judge — CONFIRMED.** Guideline line 264 explicitly: `fetch()` works in default runtime. `@ai-sdk/anthropic` is fetch-based. The backend doc is correct; keep `judge.ts` in the default runtime.
- **Deps are ALREADY in `package.json`** (`@ai-sdk/anthropic ^3.0.83`, `ai ^6.0.202`, `zod ^4.4.3`) and `node_modules/ai` is symlinked. **The backend doc's central premise — "you must `pnpm add` these or imports fail" — is STALE/WRONG.** They're installed. Do NOT run `pnpm add` re-pinning; you risk churning the lockfile. Just `import` them. (One real watch-item remains: confirm a single `zod` copy with `pnpm why zod` — but don't add deps.)

**Actual errors to fix:**
- **Model id is wrong/unverified.** Backend doc defaults `JUDGE_MODEL` to `"claude-sonnet-4-5"`; the eval doc says "Claude Sonnet 4." These are different models and a wrong string is a silent 404 inside the action. **Pin one verified id in an env var** and test `judge:judgeCriterion` in isolation *before* wiring the workflow. Do not hardcode.
- **`@ai-sdk/anthropic` is v3.0.83, not "not installed."** The provider major version matters for the `anthropic(modelId)` call shape vs AI SDK v6 — verify `createAnthropic`/`generateObject` interop with one smoke test. This is the highest-likelihood "it doesn't run" failure.
- **Gating math — minor but real bug risk:** the eval doc computes `qualityScore` even when gates fail and labels it `reason:"GATE"`. Fine, but `objection_handling` has `score:5` "if no trigger occurred" — that inflates the weighted score for every clean call (30% weight pinned at max). Defensible, but document it; a reviewer will notice clean calls all score artificially high on that axis.
- **Cohen's κ degenerate case:** with a small stratified gold set, if humans and judge both fail every gate item, `pe→1` and κ is undefined/0. The TS guards `pe===1?1:...` but the *displayed* number will mislead. Show `n` and raw confusion counts next to κ (the doc does this — keep it) so a κ of 0 from a degenerate split isn't read as "judge is random."
- **Workflow determinism:** the handler does `for (const c of criteria)` over a `step.runQuery` result — fine and deterministic (journaled). No violation. Sequential is correct for the take-home; ignore the parallel `Promise.all` option.
- **`convex.config.ts` typo `workfllow`:** functionally fine (verified `app.use` is called). Rename for hygiene; do **not** touch `app.use(...)` itself or the workflow component tables vanish.

## 3. MUST-FIX BEFORE CODING (ordered)

1. **Set + verify `ANTHROPIC_API_KEY` and `JUDGE_MODEL` (correct, real model id)** via `npx convex env set`. One smoke test of `generateObject` with `@ai-sdk/anthropic@3` + `ai@6` + `zod@4` **before** any other code. This is the make-or-break "it runs" gate.
2. **Confirm single zod copy:** `pnpm why zod`. If duplicated, dedupe — a v3/v4 split silently breaks `generateObject` schema detection.
3. Write `schema.ts` **without** `transcriptTurns`, without `version`/snapshot, 6 criteria. Push with `npx convex dev`.
4. `seed.ts`: 6 criteria (prompts from eval doc, verbatim, in DB) + the 6 synthetic transcripts + **their gold labels** (so Validation renders numbers day one).
5. `judge.ts` (default runtime) → test via `npx convex run`. Then `evaluations.ts` → `workflows.ts` → wire `start`.
6. `validation.ts`: % agreement + Cohen's κ + violation recall only.
7. Minimal UI: 4 views, plain tables, badges, gate banner. No tokens/router/drawer.

## 4. RECOMMENDED FINAL SHAPE

**Judge: `generateObject` in an `internalAction`. NOT `@convex-dev/agent`.** Confirmed correct — stateless structured scoring, temp 0, Zod-validated out. Agent buys threads/memory you don't use. Easiest to defend in the walkthrough.

**Workflow: YES, keep `@convex-dev/workflow`** over a `ctx.scheduler` fan-out — but it's a close call. Justification: it's *already configured* in `convex.config.ts`, gives you per-criterion `{retry:true}` against Anthropic 429/529 for free (the brief rewards eval rigor / not faking results), and durable status. A hand-rolled scheduler fan-out would need manual retry + completion-counting. Since the component is installed and the API is verified, the workflow is the lower-risk path **and** a better walkthrough story. (If the smoke test in step 1 reveals workflow friction, the fallback is `ctx.scheduler.runAfter` looping criteria + a counter mutation — keep that escape hatch in mind, don't pre-build it.)

**Files (~10):**
- `schema.ts` (6 tables: `transcripts`, `criteria`, `evaluations`, `criterionScores`, `deterministicChecks`, `humanLabels` — drop `transcriptTurns`, `evidenceQuotes` as own table → store quotes as a bounded array on `criterionScores`)
- `criteria.ts`, `transcripts.ts`, `evaluations.ts`, `judge.ts`, `workflows.ts`, `validation.ts`, `humanLabels.ts`, `seed.ts`
- `convex.config.ts` (rename typo only)

**Criteria (6, all in DB):** `compliance` (gate), `identity_disclosure` (gate), `hallucination` (gate, needs ground truth), `empathy` (1–5), `objection_handling` (1–5), `task_completion` (rubric). Drop `resolution_quality`. The 3-gate decision is well-argued — keep it.

**Screens (4, minimal):**
1. Transcripts list (status, gate column, overall, Run button) — gate-fail rows tinted.
2. Evaluation detail (gate banner + per-criterion cards w/ rationale + evidence quotes + judge model/temp trust line).
3. Criteria manager (table + edit prompt in DB — this is the graded "tweaking a criterion is easy" requirement; keep it simple, a textarea, no drawer).
4. **Validation (centerpiece):** per-criterion % agreement + Cohen's κ + **violation recall** + confusion counts + a disagreement list linking to the eval. Label empathy "subjective — lower ceiling." This is what wins the grade; spend your spare time here, not on tokens.

**Evidence quotes:** store as `v.array(v.string())` on `criterionScores` (author/judge-bounded, ~1–5 items) — drop the separate `evidenceQuotes` table. Simpler, satisfies guidelines (bounded, small).

The eval methodology doc is the best of the four and closest to ship-ready — anchor the build on it. Cut the UI doc to a third of its size. Treat the synthetic-data doc's 6 labeled transcripts as the deliverable's gold set (verify the installment math `$500 + $673.66×2 = $1,847.32` — it's correct).