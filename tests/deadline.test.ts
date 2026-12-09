import { describe, it, expect } from 'vitest';
import { isExpired, shouldAlert } from '../lib/deadline';
import fs from 'node:fs';
import path from 'node:path';

describe('lib/deadline', () => {
  const TODAY = '2026-12-09';

  describe('isExpired', () => {
    it('returns false for null, undefined, or empty string', () => {
      expect(isExpired(null, TODAY)).toBe(false);
      expect(isExpired(undefined, TODAY)).toBe(false);
      expect(isExpired('', TODAY)).toBe(false);
      expect(isExpired('   ', TODAY)).toBe(false);
    });

    it('correctly handles ISO dates', () => {
      // Past
      expect(isExpired('2026-11-14', TODAY)).toBe(true);
      // Future
      expect(isExpired('2026-12-31', TODAY)).toBe(false);
      // Today (equal to today is not expired)
      expect(isExpired('2026-12-09', TODAY)).toBe(false);
    });

    it('correctly handles Day-Month-Year dates', () => {
      expect(isExpired('31 Dec 2026', TODAY)).toBe(false);
      expect(isExpired('5 Jan 2027', TODAY)).toBe(false);
      expect(isExpired('31 December 2026', TODAY)).toBe(false);
      expect(isExpired('5 Nov 2026', TODAY)).toBe(true);
      expect(isExpired('30 June 2025', TODAY)).toBe(true);
    });

    it('correctly handles Month-Day-Year dates', () => {
      expect(isExpired('January 10, 2027', TODAY)).toBe(false);
      expect(isExpired('Jan 10, 2027', TODAY)).toBe(false);
      expect(isExpired('November 14, 2026', TODAY)).toBe(true);
    });

    it('correctly handles unambiguous numeric dates (one part > 12)', () => {
      // 14 > 12 -> 14th of November 2026 (past)
      expect(isExpired('11/14/2026', TODAY)).toBe(true);
      // 26 > 12 -> 26th of September 2026 (past)
      expect(isExpired('9/26/2026', TODAY)).toBe(true);
      // 28 > 12 -> 28th of December 2026 (future)
      expect(isExpired('12/28/2026', TODAY)).toBe(false);
      // Day first: 25/11/2026 (past)
      expect(isExpired('25/11/2026', TODAY)).toBe(true);
    });

    it('returns false for ambiguous numeric dates (both parts <= 12)', () => {
      // Could be May 6 or June 5 -> ambiguous, must return false (unknown)
      expect(isExpired('05/06/2026', TODAY)).toBe(false);
      expect(isExpired('01/02/2027', TODAY)).toBe(false);
      expect(isExpired('12/12/2026', TODAY)).toBe(false);
    });

    it('returns false for unknown calendars or scripts (Bikram Sambat, Nepali script)', () => {
      expect(isExpired('15 Poush 2083', TODAY)).toBe(false);
      expect(isExpired('२०८३ माघ २', TODAY)).toBe(false);
      expect(isExpired('Rolling deadline / ASAP', TODAY)).toBe(false);
    });

    it('returns false for impossible dates', () => {
      expect(isExpired('31 Feb 2026', TODAY)).toBe(false);
      expect(isExpired('31 April 2026', TODAY)).toBe(false);
      expect(isExpired('13/35/2026', TODAY)).toBe(false);
      expect(isExpired('32 Dec 2026', TODAY)).toBe(false);
    });

    it('treats a deadline equal to today as not expired', () => {
      expect(isExpired('9 Dec 2026', TODAY)).toBe(false);
      expect(isExpired('December 9, 2026', TODAY)).toBe(false);
      expect(isExpired('2026-12-09', TODAY)).toBe(false);
    });
  });

  describe('shouldAlert', () => {
    it('returns false when isInternship is false regardless of deadline', () => {
      expect(shouldAlert({ isInternship: false, deadlineText: '31 Dec 2026' }, TODAY)).toBe(false);
      expect(shouldAlert({ isInternship: false, deadlineText: null }, TODAY)).toBe(false);
    });

    it('returns true when isInternship is true and deadline is active or null or unknown', () => {
      expect(shouldAlert({ isInternship: true, deadlineText: '31 Dec 2026' }, TODAY)).toBe(true);
      expect(shouldAlert({ isInternship: true, deadlineText: null }, TODAY)).toBe(true);
      expect(shouldAlert({ isInternship: true, deadlineText: '15 Poush 2083' }, TODAY)).toBe(true);
    });

    it('returns false when isInternship is true but deadline is expired', () => {
      expect(shouldAlert({ isInternship: true, deadlineText: '11/14/2026' }, TODAY)).toBe(false);
      expect(shouldAlert({ isInternship: true, deadlineText: '5 Nov 2026' }, TODAY)).toBe(false);
    });

    it('evaluates every example in eval/labels.json with deadlineText matching its label', () => {
      const labelsPath = path.resolve(__dirname, '../eval/labels.json');
      const data = JSON.parse(fs.readFileSync(labelsPath, 'utf8'));

      const examplesWithDeadline = data.examples.filter(
        (ex: { deadlineText: string | null }) => ex.deadlineText !== null
      );

      expect(examplesWithDeadline.length).toBeGreaterThan(0);

      for (const example of examplesWithDeadline) {
        const alert = shouldAlert(
          {
            isInternship: example.isInternship,
            deadlineText: example.deadlineText,
          },
          '2026-12-09'
        );

        expect(
          alert,
          `Failed for ${example.file} (${example.deadlineText}): expected ${example.label} but got ${alert}`
        ).toBe(example.label);
      }
    });
  });
});
