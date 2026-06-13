# Product

## Register

product

## Users

QA reviewers, CS leads, and engineers at Domu (and at client institutions) who need to audit AI collections voice agent call quality at scale — without listening to every call manually. These users are technical or semi-technical, working in a professional/regulated context (financial services, insurance, healthcare). They care about speed, precision, and auditability; they distrust vague scores without clear reasoning.

## Product Purpose

An internal QA evaluation dashboard that automatically scores collections voice agent transcripts against FDCPA-compliance, empathy/tone, factual accuracy, task completion, escalation handling, and identity verification criteria — using an LLM-as-judge pipeline backed by Claude. Teams feed in transcripts (captured from Vapi or generated synthetically), run evaluations, inspect per-criterion scores with judge rationale, and can add human labels to validate or override the judge. The output is readable by a non-author, criteria are easily tuned, and the system runs without the builder in the room.

Success = a CS lead can open the dashboard, pick any transcript, see a full scorecard with pass/fail and reasoning, and flag a compliance risk — all in under two minutes.

## Brand Personality

Precise, legible, trustworthy. This is internal compliance tooling, not a consumer app. The tone is clinical-but-not-sterile: authoritative and clear, with enough visual warmth to not feel like a raw log viewer. Think "compliance officer's trusted terminal."

## Anti-references

- Generic SaaS dashboards with cream/sand backgrounds and cheerful UI — this handles serious regulatory content
- Analytics tools plastered with gradient-filled KPI cards and hero metric widgets
- Dark-mode tools that go full "hacker terminal" with neon syntax highlighting — too aggressive for a compliance context
- DeepEval/LangSmith-style dense monochrome data grids without context — needs readable reasoning, not just scores

## Design Principles

1. **Score is never enough** — every evaluation result must show the judge's reasoning alongside the verdict; raw numbers without explanation are not auditable
2. **Legibility over density** — compliance content must be readable at a glance; prefer clear hierarchy and whitespace over packing in more data
3. **Actionable at every level** — each screen should tell the user what to do next (run eval, flag a violation, add a human label); no dead ends
4. **Earn trust through transparency** — show how the judge arrived at its verdict, make it easy to disagree (human label), and surface agreement metrics
5. **Operable without the author** — adding or tweaking a criterion, uploading a transcript, running a batch eval must be possible with zero knowledge transfer

## Accessibility & Inclusion

WCAG AA minimum. Reduced motion support required (compliance tooling may be used in high-stakes auditing contexts). Color must not be the sole indicator of pass/fail status — use icons + color. Sufficient contrast on all text, including judge rationale blocks.
