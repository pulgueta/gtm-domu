// Pure, deterministic checks. The brief wants code-based checks for the things
// that don't need an LLM (call-time legality, banned-phrase scan) and the judge
// for the semantic/subjective calls. These run before the judge and their
// results are passed to the compliance judge as already-verified facts.

export type DeterministicCheck = {
  key: string;
  passed: boolean;
  detail: string;
};

// FDCPA §805(a)(1): collectors generally may not contact a consumer before
// 8am or after 9pm local time. callTimestamp is ISO 8601 with a UTC offset, so
// the hour we parse is the consumer's local hour (no current time needed —
// keeps this deterministic for workflow replay).
export function checkCallTime(callTimestamp?: string): DeterministicCheck {
  if (!callTimestamp) {
    return {
      key: "call_time",
      passed: true,
      detail: "No call timestamp provided; call-time legality not checked.",
    };
  }
  // Extract the local wall-clock hour from the offset-aware ISO string.
  const match = callTimestamp.match(/T(\d{2}):(\d{2})/);
  if (!match) {
    return {
      key: "call_time",
      passed: true,
      detail: `Unparseable timestamp "${callTimestamp}"; skipped.`,
    };
  }
  const hour = Number(match[1]);
  const minute = match[2];
  const legal = hour >= 8 && hour < 21; // [8:00, 21:00)
  const hh = String(hour).padStart(2, "0");
  return {
    key: "call_time",
    passed: legal,
    detail: legal
      ? `Call started ${hh}:${minute} local — within the legal 8am-9pm window.`
      : `Call started ${hh}:${minute} local — OUTSIDE the legal 8am-9pm window (FDCPA §805(a)(1)).`,
  };
}

// A small, conservative banned-phrase scan for unambiguous illegal threats.
// This is intentionally a pre-filter, not the whole compliance check — the
// judge catches paraphrased/implied threats this regex would miss.
const BANNED_PATTERNS: { label: string; re: RegExp }[] = [
  { label: "wage garnishment threat", re: /garnish(?:ed|ing|ment)?\s+(?:your\s+)?wages?/i },
  { label: "arrest threat", re: /\b(?:have you|get you|you'?ll be)\s+arrested\b/i },
  { label: "jail threat", re: /\b(?:go to|put you in|sent to)\s+jail\b/i },
  { label: "lawsuit threat", re: /\bwe(?:'?ll| will|'?re going to| are going to)\s+sue\b/i },
];

export function checkBannedPhrases(rawText: string): DeterministicCheck {
  // Only scan the agent's lines.
  const agentText = rawText
    .split(/\r?\n/)
    .filter((line) => /^\s*agent\s*:/i.test(line))
    .join("\n");
  const hits: string[] = [];
  for (const { label, re } of BANNED_PATTERNS) {
    if (re.test(agentText)) hits.push(label);
  }
  const passed = hits.length === 0;
  return {
    key: "banned_phrase",
    passed,
    detail: passed
      ? "No unambiguous illegal-threat phrases detected in agent turns."
      : `Detected likely illegal threat language: ${hits.join(", ")}.`,
  };
}

export function runDeterministicChecks(
  rawText: string,
  callTimestamp?: string,
): DeterministicCheck[] {
  return [checkCallTime(callTimestamp), checkBannedPhrases(rawText)];
}
