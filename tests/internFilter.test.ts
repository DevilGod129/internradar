import { describe, expect, it } from 'vitest';
import { hasInternSignal, internContext } from '@/lib/internFilter';

describe('hasInternSignal', () => {
  const yes = [
    'Software Engineering Intern',
    'Apply for our internship program',
    'Management Trainee 2027',
    'We are hiring INTERNS this summer',
    'Intern-ship opportunities',
    'इन्टर्नसिप अवसर',
    'सफ्टवेयर इन्टर्न आवश्यक छ',
  ];
  const no = [
    'Our international offices span three countries.',
    'Internal tools engineer (full-time)',
    'Internet banking support officer',
    'InternRadar dashboard',
    'Junior Backend Developer',
    '',
  ];
  for (const text of yes) it(`matches: ${text}`, () => expect(hasInternSignal(text)).toBe(true));
  for (const text of no) it(`ignores: ${text || '(empty)'}`, () => expect(hasInternSignal(text)).toBe(false));
});

describe('internContext', () => {
  it('returns nothing when there is no signal', () => {
    expect(internContext('a\nb')).toEqual({ text: '', hits: 0, truncated: false });
  });

  it('includes surrounding lines using the default window', () => {
    const r = internContext('x1\nx2\nx3\nIntern role\ny1');
    expect(r.hits).toBe(1);
    expect(r.text).toBe('x1\nx2\nx3\nIntern role\ny1');
  });

  it('separates distant hits into blocks', () => {
    const lines = ['a', 'b', 'c', 'Intern role', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'Trainee program', 'x'];
    const r = internContext(lines.join('\n'), { before: 1, after: 1 });
    expect(r.hits).toBe(2);
    expect(r.text).toBe('c\nIntern role\nd\n\nk\nTrainee program\nx');
  });

  it('merges overlapping windows without duplicating lines', () => {
    const r = internContext('Intern one\nx\nIntern two\ny', { before: 0, after: 1 });
    expect(r.text).toBe('Intern one\nx\nIntern two\ny');
  });

  it('truncates at a block boundary and flags it', () => {
    const lines = Array.from({ length: 200 }, (_, i) => (i % 20 === 0 ? `Intern posting ${i}` : `filler line ${i}`));
    const r = internContext(lines.join('\n'), { before: 0, after: 0, maxChars: 60 });
    expect(r.truncated).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(60);
  });

  it('slices an oversized first block', () => {
    const r = internContext(`Intern ${'x'.repeat(100)}`, { maxChars: 50 });
    expect(r.truncated).toBe(true);
    expect(r.text.length).toBe(50);
  });
});