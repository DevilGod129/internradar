import { describe, expect, it } from "vitest";
import { normalizeDeadlineText } from "@/lib/deadlineText";

describe("normalizeDeadlineText", () => {
  const cases: Array<[string | null | undefined, string | null]> = [
    ["31 Dec 2026", "31 Dec 2026"],
    ["Apply by 31 Dec 2026", "31 Dec 2026"],
    ["apply before 5 Jan 2027", "5 Jan 2027"],
    ["Deadline: 12/28/2026", "12/28/2026"],
    ["Last date to apply: 5 Jan 2027", "5 Jan 2027"],
    ["Closing date - 10 January 2027", "10 January 2027"],
    ["Applications close on 15 Poush 2083", "15 Poush 2083"],
    ["by 2027-01-10", "2027-01-10"],
    ["२०८३ माघ २", "२०८३ माघ २"],
    ["  ", null],
    ["Deadline:", null],
    [null, null],
    [undefined, null],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} gives ${JSON.stringify(expected)}`, () => {
      expect(normalizeDeadlineText(input)).toBe(expected);
    });
  }
});
