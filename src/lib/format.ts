export type Turn = { role: "agent" | "consumer" | "system"; text: string; idx: number };

// Parse role-tagged raw transcript text into turns for the transcript pane.
export function parseTurns(rawText: string): Turn[] {
  const turns: Turn[] = [];
  let idx = 0;
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z]+)\s*:\s*(.*)$/);
    if (m) {
      const speaker = m[1].toLowerCase();
      const role: Turn["role"] =
        speaker === "agent" || speaker === "ai"
          ? "agent"
          : speaker === "consumer" || speaker === "user" || speaker === "customer"
            ? "consumer"
            : "system";
      turns.push({ role, text: m[2], idx: idx++ });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text += " " + line;
    } else {
      turns.push({ role: "system", text: line, idx: idx++ });
    }
  }
  return turns;
}

export function relativeTime(ms?: number): string {
  if (!ms) return "—";
  const diff = Date.now() - ms;
  const s = Math.round(diff / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function fmtPct(x: number): string {
  if (Number.isNaN(x)) return "—";
  return `${Math.round(x * 100)}%`;
}

export function fmtNum(x: number, digits = 2): string {
  if (Number.isNaN(x)) return "—";
  return x.toFixed(digits);
}

export function sourceLabel(source: string): string {
  return source === "vapi" ? "Vapi" : source === "synthetic" ? "Synthetic" : "Manual";
}

// Count role-tagged turns. A real conversation has alternating agent/consumer
// turns; a dropped or truncated call (e.g. a Vapi web test that disconnected
// after "Hey.") has almost none — those scores are noise, not signal.
export function turnStats(rawText: string): { agent: number; consumer: number; total: number } {
  const turns = parseTurns(rawText);
  const agent = turns.filter((t) => t.role === "agent").length;
  const consumer = turns.filter((t) => t.role === "consumer").length;
  return { agent, consumer, total: turns.length };
}

// A transcript too short to evaluate meaningfully: the consumer never engaged,
// or the whole exchange is one or two lines. We flag (don't hide) these so a
// reviewer reads them as "don't trust this score" rather than "the agent failed".
export function isIncompleteTranscript(rawText: string): boolean {
  const { consumer, total } = turnStats(rawText);
  return total < 4 || consumer === 0;
}

// Judge self-reported confidence (0–1) → a human-readable band. A low number is
// the judge telling you it was unsure — it should pull the verdict toward review.
export function confidenceBand(value: number): {
  label: string;
  tone: "pass" | "warn" | "fail";
} {
  if (value >= 0.8) return { label: "high", tone: "pass" };
  if (value >= 0.5) return { label: "medium", tone: "warn" };
  return { label: "low", tone: "fail" };
}
