import type { ClassifyResult } from './classify';
import { hasInternSignal } from './internFilter';

const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

const DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}\\b`, 'i'),
  new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`, 'i'),
];

const CUE =
  /\b(?:apply|applications?|deadline|last date|closing|closes|hiring|vacanc(?:y|ies)|openings?|submit|send your cv|register)\b/i;
const NEGATIVE = /\b(?:closed|no (?:current )?openings?|check back|not (?:currently )?hiring|expired)\b/i;
const URL_PATTERN = /https?:\/\/[^\s)>\]"']+/i;

// Last-resort classifier, no model. Conservative: needs intern wording plus an
// "apply / deadline / opening" cue nearby, and skips anything that says closed.
export function ruleClassify(text: string): ClassifyResult {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const seen = new Set<string>();
  const postings: ClassifyResult['postings'] = [];

  lines.forEach((line, i) => {
    if (postings.length >= 5 || !line || line.length > 140 || !hasInternSignal(line)) return;
    const windowText = lines.slice(Math.max(0, i - 1), i + 7).join('\n');
    if (!CUE.test(windowText) || NEGATIVE.test(windowText)) return;

    const title = line.replace(/^[\s\-*•·]+/, '').trim();
    const key = title.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    let deadlineText: string | null = null;
    for (const pattern of DATE_PATTERNS) {
      const m = windowText.match(pattern);
      if (m) {
        deadlineText = m[0];
        break;
      }
    }
    const applyUrl = windowText.match(URL_PATTERN)?.[0] ?? null;
    postings.push({ isInternship: true, title: `${title.slice(0, 110)} (unverified)`, deadlineText, applyUrl });
  });

  return { postings, truncated: false };
}