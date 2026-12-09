import { describe, expect, it } from 'vitest';
import { diffAdded, hashText, normalizeLines, normalizeText } from '../lib/diff';

describe('diff module', () => {
  describe('hashText', () => {
    it('returns 64-character hex sha256 hash', () => {
      const hash = hashText('hello world');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('normalizes whitespace: trims lines and collapses spaces', () => {
      const h1 = hashText('  Software   Engineer  \n  Kathmandu  ');
      const h2 = hashText('Software Engineer\nKathmandu');
      expect(h1).toBe(h2);
    });

    it('handles CRLF vs LF and blank lines consistently', () => {
      const h1 = hashText('Line 1\r\n\r\nLine 2\r\n');
      const h2 = hashText('Line 1\nLine 2');
      expect(h1).toBe(h2);
    });

    it('produces identical hash for empty string and whitespace-only string', () => {
      const h1 = hashText('');
      const h2 = hashText('   \n  \t  \n  ');
      expect(h1).toBe(h2);
    });
  });

  describe('normalizeLines & normalizeText', () => {
    it('collapses internal spaces, trims lines, and filters empty lines', () => {
      const lines = normalizeLines('  Hello   World \n\n   Foo   Bar  \n   ');
      expect(lines).toEqual(['Hello World', 'Foo Bar']);
      expect(normalizeText('  Hello   World \n\n   Foo   Bar  \n   ')).toBe('Hello World\nFoo Bar');
    });
  });

  describe('diffAdded', () => {
    it('returns baseline result when prev is null', () => {
      const next = 'Software Engineering Intern\nKathmandu';
      const result = diffAdded(null, next);

      expect(result).toEqual({
        baseline: true,
        hash: hashText(next),
        added: [],
      });
    });

    it('returns baseline result when prev is undefined', () => {
      const next = 'QA Intern';
      const result = diffAdded(undefined, next);

      expect(result).toEqual({
        baseline: true,
        hash: hashText(next),
        added: [],
      });
    });

    it('returns empty added lines on no change', () => {
      const text = 'Backend Intern\nKathmandu\nApply by Dec 30';
      const result = diffAdded(text, text);

      expect(result).toEqual({
        baseline: false,
        hash: hashText(text),
        added: [],
      });
    });

    it('detects one added line', () => {
      const prev = 'Backend Intern\nKathmandu';
      const next = 'Backend Intern\nFrontend Intern\nKathmandu';
      const result = diffAdded(prev, next);

      expect(result).toEqual({
        baseline: false,
        hash: hashText(next),
        added: ['Frontend Intern'],
      });
    });

    it('preserves the order of next when multiple lines are added', () => {
      const prev = 'Header\nFooter';
      const next = 'Header\nRole 1\nRole 2\nRole 3\nFooter';
      const result = diffAdded(prev, next);

      expect(result.baseline).toBe(false);
      expect(result.added).toEqual(['Role 1', 'Role 2', 'Role 3']);
    });

    it('produces no additions when lines are removed only', () => {
      const prev = 'Line 1\nLine 2\nLine 3';
      const next = 'Line 1\nLine 3';
      const result = diffAdded(prev, next);

      expect(result).toEqual({
        baseline: false,
        hash: hashText(next),
        added: [],
      });
    });

    it('produces no additions when lines are reordered', () => {
      const prev = 'Line A\nLine B\nLine C';
      const next = 'Line C\nLine A\nLine B';
      const result = diffAdded(prev, next);

      expect(result).toEqual({
        baseline: false,
        hash: hashText(next),
        added: [],
      });
    });

    it('produces no additions and matching hash for whitespace-only changes', () => {
      const prev = 'Frontend Intern\nKathmandu';
      const next = '   Frontend   Intern   \r\n\r\n   Kathmandu   ';
      const result = diffAdded(prev, next);

      expect(result).toEqual({
        baseline: false,
        hash: hashText(prev),
        added: [],
      });
    });

    it('handles duplicate lines correctly', () => {
      // Duplicate of existing line in prev produces no additions
      const prev = 'Existing Line';
      const next = 'Existing Line\nExisting Line';
      expect(diffAdded(prev, next).added).toEqual([]);

      // Duplicate of new line produces exactly one entry, preserving order of first appearance
      const nextWithNewDuplicates = 'Existing Line\nNew Line 1\nNew Line 2\nNew Line 1';
      expect(diffAdded(prev, nextWithNewDuplicates).added).toEqual(['New Line 1', 'New Line 2']);
    });

    it('handles empty strings', () => {
      // Both empty
      const emptyBoth = diffAdded('', '');
      expect(emptyBoth).toEqual({
        baseline: false,
        hash: hashText(''),
        added: [],
      });

      // prev empty string (not null/undefined) -> next lines are added
      const prevEmpty = diffAdded('', 'New Posting');
      expect(prevEmpty).toEqual({
        baseline: false,
        hash: hashText('New Posting'),
        added: ['New Posting'],
      });

      // next empty string
      const nextEmpty = diffAdded('Old Posting', '');
      expect(nextEmpty).toEqual({
        baseline: false,
        hash: hashText(''),
        added: [],
      });
    });
  });
});
