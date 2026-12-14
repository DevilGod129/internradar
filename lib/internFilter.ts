// Keyword filter: decides whether text is worth sending to the classifier at all.
const INTERN_PATTERN =
  /\b(?:interns?|internships?|trainees?|traineeships?|apprentices?|apprenticeships?)\b|इन्टर्न|इन्टर्नसिप|प्रशिक्षार्थी|प्रशिक्षु/iu;

export interface InternContext {
  text: string;
  hits: number;
  truncated: boolean;
}

export function hasInternSignal(text: string): boolean {
  return INTERN_PATTERN.test(text);
}

export function internContext(
  text: string,
  opts: { before?: number; after?: number; maxChars?: number } = {},
): InternContext {
  const before = opts.before ?? 3;
  const after = opts.after ?? 7;
  const maxChars = opts.maxChars ?? 6000;

  const lines = text.split(/\r?\n/);
  const hitIdx: number[] = [];
  lines.forEach((line, i) => {
    if (INTERN_PATTERN.test(line)) hitIdx.push(i);
  });
  if (hitIdx.length === 0) return { text: '', hits: 0, truncated: false };

  const ranges: Array<[number, number]> = [];
  for (const i of hitIdx) {
    const start = Math.max(0, i - before);
    const end = Math.min(lines.length - 1, i + after);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  }

  const blocks = ranges.map(([s, e]) => lines.slice(s, e + 1).join('\n'));
  let out = '';
  let truncated = false;
  for (const block of blocks) {
    const candidate = out ? `${out}\n\n${block}` : block;
    if (candidate.length > maxChars) {
      truncated = true;
      break;
    }
    out = candidate;
  }
  if (!out) {
    out = blocks[0].slice(0, maxChars);
    truncated = true;
  }
  return { text: out, hits: hitIdx.length, truncated };
}