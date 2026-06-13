import { httpRouter } from "convex/server";
import { httpAction, internalMutation } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v, type Infer } from "convex/values";
import { vAccountContext } from "./schema";

type VapiAccount = Infer<typeof vAccountContext>;

// Close the loop with Vapi. Set this URL as the assistant's Server URL with the
// `end-of-call-report` server message enabled; each finished call then lands
// here, becomes a transcript, AND auto-starts the eval workflow — so the call
// appears (and is scored) on the Overview / Transcripts views with no clicks.
// Paste-import still works without any of this.
const http = httpRouter();

// The hallucination gate judges the agent's factual claims against the account
// ground truth for THIS call. We take it from whatever the call carried — an
// explicit `call.metadata.accountContext`, or the same dynamic-variable values
// that filled the assistant's prompt (`assistantOverrides.variableValues`) — and
// coerce it into the account shape. Nothing call-specific is hardcoded: every
// real call supplies its own account, so the gate stays meaningful instead of
// being measured against a fixed demo debtor. A call that carries no account
// data simply has no ground truth, and the judge degrades gracefully.
function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function toAccountContext(raw: unknown): VapiAccount | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const acc: VapiAccount = {};

  const consumerName = asString(r.consumerName);
  if (consumerName) acc.consumerName = consumerName;
  const creditor = asString(r.creditor);
  if (creditor) acc.creditor = creditor;
  const dueDate = asString(r.dueDate);
  if (dueDate) acc.dueDate = dueDate;
  const accountLast4 = asString(r.accountLast4);
  if (accountLast4) acc.accountLast4 = accountLast4;

  // Balance may arrive as a number or a formatted string ("$2,310.50").
  if (typeof r.balance === "number" && Number.isFinite(r.balance)) {
    acc.balance = r.balance;
  } else {
    const digits = asString(r.balance)?.replace(/[^0-9.]/g, "");
    if (digits) {
      const n = Number(digits);
      if (Number.isFinite(n)) acc.balance = n;
    }
  }

  if (Array.isArray(r.fees)) {
    const fees = r.fees.filter((f): f is string => typeof f === "string");
    if (fees.length) acc.fees = fees;
  }

  // Fold an authorized payment-plan offer into notes so the judge treats it as a
  // permitted, true offer rather than a fabricated settlement.
  const planOffer = asString(r.paymentPlanOffer);
  const notes = [asString(r.notes), planOffer && `Pre-authorized payment option: ${planOffer}.`]
    .filter(Boolean)
    .join(" ");
  if (notes) acc.notes = notes;

  return Object.keys(acc).length ? acc : undefined;
}

http.route({
  path: "/vapi/end-of-call",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const message = (body as { message?: Record<string, unknown> }).message ?? {};
    if (message.type && message.type !== "end-of-call-report") {
      // Acknowledge other server messages without creating transcripts.
      return new Response(JSON.stringify({ ok: true, ignored: message.type }), { status: 200 });
    }
    const artifact = (message.artifact ?? {}) as { transcript?: string };
    const call = (message.call ?? {}) as {
      id?: string;
      metadata?: { accountContext?: unknown };
      assistantOverrides?: { variableValues?: unknown };
    };
    const transcript = artifact.transcript;
    if (!transcript || typeof transcript !== "string") {
      return new Response("No transcript in payload", { status: 422 });
    }

    // Per-call ground truth: an explicit metadata.accountContext wins; otherwise
    // reuse the dynamic-variable values that filled the prompt. Both are coerced
    // and shape-checked so a malformed payload can never trip the validator.
    const accountContext: VapiAccount | undefined =
      toAccountContext(call.metadata?.accountContext) ??
      toAccountContext(call.assistantOverrides?.variableValues);

    const { transcriptId, created } = await ctx.runMutation(
      internal.http.ingestVapiTranscript,
      { rawText: transcript, vapiCallId: call.id, accountContext },
    );

    // Auto-start the eval for genuinely new calls; skip webhook retries (dedup).
    let evaluationId: string | undefined;
    if (created) {
      evaluationId = await ctx.runMutation(api.evaluations.start, { transcriptId });
    }

    return new Response(JSON.stringify({ ok: true, transcriptId, created, evaluationId }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }),
});

// Vapi formats turns as "AI: ..." / "User: ...". Normalize to the Agent/Consumer
// convention the rest of the tool (and the judge) expects.
function normalizeVapiTranscript(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*AI\s*:/i, "Agent:")
        .replace(/^\s*(User|Customer|Human)\s*:/i, "Consumer:"),
    )
    .join("\n");
}

export const ingestVapiTranscript = internalMutation({
  args: {
    rawText: v.string(),
    vapiCallId: v.optional(v.string()),
    accountContext: v.optional(vAccountContext),
  },
  handler: async (ctx, args) => {
    // Dedupe repeat webhook deliveries by call id.
    if (args.vapiCallId) {
      const existing = await ctx.db
        .query("transcripts")
        .withIndex("by_vapiCallId", (q) => q.eq("vapiCallId", args.vapiCallId))
        .unique();
      if (existing) return { transcriptId: existing._id, created: false };
    }
    const transcriptId = await ctx.db.insert("transcripts", {
      title: `Vapi call ${args.vapiCallId ?? new Date().toISOString().slice(0, 16)}`,
      source: "vapi",
      rawText: normalizeVapiTranscript(args.rawText),
      vapiCallId: args.vapiCallId,
      accountContext: args.accountContext,
    });
    return { transcriptId, created: true };
  },
});

export default http;
