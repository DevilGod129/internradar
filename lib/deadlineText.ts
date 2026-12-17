// Removes leading cue words so every provider stores the same text: "Apply by 31 Dec 2026" becomes "31 Dec 2026".
const LEADING_CUE =
  /^(?:(?:applications?\s+)?(?:close|closes|closing|due|open\s+until)\s*(?:on|by|date)?|apply\s+(?:by|before|until)|last\s+date(?:\s+to\s+apply)?|deadline|closing\s+date|until|before|by|on)\b[\s:–—-]*/i;

export function normalizeDeadlineText(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  let out = value.trim();
  for (let i = 0; i < 3; i++) {
    const next = out.replace(LEADING_CUE, "").trim();
    if (next === out) break;
    out = next;
  }
  return out.length > 0 ? out : null;
}
