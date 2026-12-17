import { describe, expect, it } from 'vitest';
import { ruleClassify } from '@/lib/ruleClassify';

describe('ruleClassify', () => {
  it('finds an open internship with a deadline', () => {
    const r = ruleClassify('Software Engineering Intern\nExample Tech, Kathmandu\nApply by 31 Dec 2026\nSend your CV');
    expect(r.postings).toHaveLength(1);
    expect(r.postings[0]).toMatchObject({
      isInternship: true,
      title: 'Software Engineering Intern (unverified)',
      deadlineText: '31 Dec 2026',
      applyUrl: null,
    });
  });

  it('picks up an apply link', () => {
    const r = ruleClassify('Data Analyst Intern\nApply here: https://example.com/apply/data-intern');
    expect(r.postings[0].applyUrl).toBe('https://example.com/apply/data-intern');
  });

  it('ignores marketing text with no opening', () => {
    expect(ruleClassify('Our internship program has trained 200 students.\nCheck back for openings.').postings).toEqual([]);
  });

  it('ignores closed postings', () => {
    expect(ruleClassify('Software Intern (Summer 2025)\nApplications closed on 30 June 2025.').postings).toEqual([]);
  });

  it('ignores substring traps', () => {
    expect(ruleClassify('Our international offices span three countries.\nInternal tools engineer (full-time).\nApply here').postings).toEqual([]);
  });

  it('needs an apply or deadline cue', () => {
    expect(ruleClassify('Past interns have gone on to become senior engineers.\nRead their stories below.').postings).toEqual([]);
  });

  it('dedupes repeated lines and caps at five', () => {
    expect(ruleClassify('Intern role\nApply now\nIntern role\nApply now').postings).toHaveLength(1);
    const many = Array.from({ length: 7 }, (_, i) => `Intern role ${i}\nApply now`).join('\n');
    expect(ruleClassify(many).postings).toHaveLength(5);
  });
});