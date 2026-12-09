export interface PostingLike {
  isInternship: boolean;
  deadlineText?: string | null;
  [key: string]: unknown;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function normalizeToday(today?: Date | string): number {
  if (!today) {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  }

  if (typeof today === 'string') {
    const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(today.trim());
    if (isoMatch) {
      return Date.UTC(
        parseInt(isoMatch[1], 10),
        parseInt(isoMatch[2], 10) - 1,
        parseInt(isoMatch[3], 10)
      );
    }
    const d = new Date(today);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  return Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
}

function validateAndCreateUtc(year: number, monthIndex: number, day: number): number | null {
  if (year < 1000 || year > 9999 || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) {
    return null;
  }

  const date = new Date(Date.UTC(year, monthIndex, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== monthIndex ||
    date.getUTCDate() !== day
  ) {
    // Impossible date (e.g. Feb 30, April 31)
    return null;
  }

  return date.getTime();
}

/**
 * Parses deadline text into a UTC timestamp if unambiguous and certainty is established.
 * Returns null if format is unknown (Bikram Sambat, Nepali script, ambiguous numeric) or impossible.
 */
function parseDeadlineUtc(deadlineText: string): number | null {
  const trimmed = deadlineText.trim();
  if (!trimmed) {
    return null;
  }

  // 1. ISO format: YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    return validateAndCreateUtc(year, month, day);
  }

  // 2. Day Month Year: e.g. "31 Dec 2026", "5 Jan 2027", "31 December 2026", "5 Nov 2026"
  const dmyMatch = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const monthName = dmyMatch[2].toLowerCase();
    const year = parseInt(dmyMatch[3], 10);
    if (monthName in MONTH_NAMES) {
      return validateAndCreateUtc(year, MONTH_NAMES[monthName], day);
    }
    return null;
  }

  // 3. Month Day Year: e.g. "January 10, 2027", "Jan 10 2027"
  const mdyMatch = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,)?\s+(\d{4})$/.exec(trimmed);
  if (mdyMatch) {
    const monthName = mdyMatch[1].toLowerCase();
    const day = parseInt(mdyMatch[2], 10);
    const year = parseInt(mdyMatch[3], 10);
    if (monthName in MONTH_NAMES) {
      return validateAndCreateUtc(year, MONTH_NAMES[monthName], day);
    }
    return null;
  }

  // 4. Numeric dates: separated by / or . or - (e.g. 11/14/2026, 9/26/2026, 12/28/2026)
  const numericMatch = /^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})$/.exec(trimmed);
  if (numericMatch) {
    const part1 = parseInt(numericMatch[1], 10);
    const part2 = parseInt(numericMatch[2], 10);
    const year = parseInt(numericMatch[3], 10);

    // Rule: numeric dates only when unambiguous (a part > 12; otherwise unknown)
    if (part1 > 12 && part2 <= 12) {
      // part1 is day, part2 is month
      return validateAndCreateUtc(year, part2 - 1, part1);
    } else if (part2 > 12 && part1 <= 12) {
      // part2 is day, part1 is month
      return validateAndCreateUtc(year, part1 - 1, part2);
    } else {
      // Ambiguous (both <= 12) or impossible (both > 12) -> return null
      return null;
    }
  }

  // Unknown format (e.g. Bikram Sambat, Nepali script, relative text)
  return null;
}

/**
 * Returns true only when deadlineText is parsed with certainty and is strictly before today.
 * Deadlines equal to today are not expired. Unknown formats return false.
 */
export function isExpired(
  deadlineText: string | null | undefined,
  today?: Date | string
): boolean {
  if (!deadlineText) {
    return false;
  }

  const deadlineUtc = parseDeadlineUtc(deadlineText);
  if (deadlineUtc === null) {
    return false;
  }

  const todayUtc = normalizeToday(today);
  return deadlineUtc < todayUtc;
}

/**
 * shouldAlert(posting, today) = isInternship && !isExpired(deadlineText, today)
 */
export function shouldAlert(
  posting: PostingLike,
  today?: Date | string
): boolean {
  if (!posting.isInternship) {
    return false;
  }
  return !isExpired(posting.deadlineText, today);
}
