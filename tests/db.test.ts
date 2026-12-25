import { describe, expect, it } from 'vitest';
import { dedupeKey, InMemoryRepository, isStillListed } from '../lib/db';

describe('isStillListed', () => {
  const page = 'Careers\nSoftware Engineering Intern - Kathmandu\nSenior Designer';

  it('finds the title ignoring case and punctuation', () => {
    expect(isStillListed('software engineering intern (Kathmandu)', page)).toBe(true);
  });

  it('is false once the title is gone from the page', () => {
    expect(isStillListed('Backend Intern', page)).toBe(false);
  });

  it('matches whole words only', () => {
    expect(isStillListed('Engineer Intern', 'Software Engineering Interns')).toBe(false);
  });

  it('never hides on unknown: no snapshot, empty or placeholder title', () => {
    expect(isStillListed('Backend Intern', null)).toBe(true);
    expect(isStillListed('', page)).toBe(true);
    expect(isStillListed('Untitled internship', page)).toBe(true);
  });

  it('ignores the rules-fallback "(unverified)" suffix', () => {
    expect(isStillListed('Senior Designer (unverified)', page)).toBe(true);
  });

  it('works for Nepali script', () => {
    expect(isStillListed('इन्टर्नशिप Frontend', 'नयाँ अवसर\nइन्टर्नशिप Frontend आवेदन खुला')).toBe(true);
  });
});

describe('dedupeKey', () => {
  it('collapses whitespace and converts title and deadline to lowercase', () => {
    const key1 = dedupeKey({ title: '  Software  Intern ', deadline_text: ' May   2025 ' });
    const key2 = dedupeKey({ title: 'software intern', deadline_text: 'may 2025' });
    expect(key1).toBe('software intern|may 2025');
    expect(key1).toBe(key2);
  });

  it('handles tabs, newlines and unicode NFKC normalization', () => {
    const key1 = dedupeKey({ title: "Software\t\nIntern\u00A0", deadline_text: '2025-12-31\n' });
    expect(key1).toBe('software intern|2025-12-31');
  });

  it('supports Nepali unicode text correctly', () => {
    const key = dedupeKey({ title: 'इन्टर्नशिप  Frontend ', deadline_text: '२०८१ असार' });
    expect(key).toBe('इन्टर्नशिप frontend|२०८१ असार');
  });

  it('defaults null or empty title to "Untitled internship"', () => {
    const keyNull = dedupeKey({ title: null, deadline_text: '2025' });
    const keyEmpty = dedupeKey({ title: '   ', deadline_text: '2025' });
    expect(keyNull).toBe('untitled internship|2025');
    expect(keyEmpty).toBe('untitled internship|2025');
  });

  it('produces different keys when deadline_text differs', () => {
    const key1 = dedupeKey({ title: 'Backend Intern', deadline_text: 'May 2025' });
    const key2 = dedupeKey({ title: 'Backend Intern', deadline_text: 'June 2025' });
    expect(key1).not.toBe(key2);
  });

  it('ignores apply_url in dedupe key', () => {
    const key1 = dedupeKey({ title: 'QA Intern', deadline_text: 'ASAP' });
    expect(key1).toBe('qa intern|asap');
  });
});

describe('InMemoryRepository', () => {
  it('manages site CRUD and active state', async () => {
    const repo = new InMemoryRepository();

    const site1 = await repo.addSite({ name: 'Site One', url: 'https://site1.com' });
    const site2 = await repo.addSite({ name: 'Site Two', url: 'https://site2.com' });

    expect(await repo.getSite(site1.id)).toEqual(site1);
    expect(await repo.getSite('non-existent')).toBeNull();

    let allSites = await repo.listSites();
    expect(allSites).toHaveLength(2);

    await repo.setSiteActive(site2.id, false);
    const activeSites = await repo.listActiveSites();
    expect(activeSites).toHaveLength(1);
    expect(activeSites[0].id).toBe(site1.id);

    allSites = await repo.listSites();
    expect(allSites.find((s) => s.id === site2.id)?.active).toBe(false);

    const nonExistentUpdate = await repo.setSiteActive('invalid-id', true);
    expect(nonExistentUpdate).toBeNull();
  });

  it('upserts and retrieves snapshots keeping only the latest per site', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    expect(await repo.getSnapshot(site.id)).toBeNull();

    const snap1 = await repo.upsertSnapshot(site.id, 'hash-1', 'content 1');
    expect(snap1.hash).toBe('hash-1');

    const snap2 = await repo.upsertSnapshot(site.id, 'hash-2', 'content 2');
    expect(snap2.hash).toBe('hash-2');

    const latest = await repo.getSnapshot(site.id);
    expect(latest?.hash).toBe('hash-2');
    expect(latest?.text).toBe('content 2');
  });

  it('handles posting insertion and deduplication', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    const post1 = await repo.insertPostingIfNew(site.id, {
      title: '  Dev Intern  ',
      deadline_text: '2025-05-01',
      apply_url: 'https://test.com/apply1',
    });

    expect(post1.inserted).toBe(true);
    expect(post1.posting.title).toBe('Dev Intern');
    expect(post1.posting.dedupe_key).toBe('dev intern|2025-05-01');

    // Duplicate insertion attempt
    const post2 = await repo.insertPostingIfNew(site.id, {
      title: 'dev intern',
      deadline_text: '2025-05-01',
      apply_url: 'https://test.com/different-apply-url',
    });

    expect(post2.inserted).toBe(false);
    expect(post2.posting.id).toBe(post1.posting.id);
  });

  it('manages notification status and unnotified posting listings', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    const { posting: p1 } = await repo.insertPostingIfNew(site.id, { title: 'Intern A' });
    const { posting: p2 } = await repo.insertPostingIfNew(site.id, { title: 'Intern B' });

    let unnotified = await repo.listUnnotifiedPostings();
    expect(unnotified).toHaveLength(2);

    const updatedP1 = await repo.markNotified(p1.id);
    expect(updatedP1?.notified_at).not.toBeNull();

    unnotified = await repo.listUnnotifiedPostings();
    expect(unnotified).toHaveLength(1);
    expect(unnotified[0].id).toBe(p2.id);

    const markMissing = await repo.markNotified('missing-id');
    expect(markMissing).toBeNull();
  });

  it('lists postings with optional limit', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    await repo.insertPostingIfNew(site.id, { title: 'P1' });
    await repo.insertPostingIfNew(site.id, { title: 'P2' });
    await repo.insertPostingIfNew(site.id, { title: 'P3' });

    const allPostings = await repo.listPostings();
    expect(allPostings).toHaveLength(3);

    const limited = await repo.listPostings({ limit: 2 });
    expect(limited).toHaveLength(2);
  });

  it('logs run history', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    const logEntry = await repo.logRun({
      site_id: site.id,
      status: 'SUCCESS',
      message: 'Run completed cleanly',
    });

    expect(logEntry.id).toBeDefined();
    expect(logEntry.site_id).toBe(site.id);
    expect(logEntry.status).toBe('SUCCESS');
  });

  it('listSitesWithLatestRun returns sites with latest run log', async () => {
    const repo = new InMemoryRepository();
    const site1 = await repo.addSite({ name: 'Site One', url: 'https://site1.com' });
    const site2 = await repo.addSite({ name: 'Site Two', url: 'https://site2.com' });

    // No runs yet
    let result = await repo.listSitesWithLatestRun();
    expect(result).toHaveLength(2);
    expect(result[0].latestRun).toBeNull();
    expect(result[1].latestRun).toBeNull();

    // Add runs
    await repo.logRun({ site_id: site1.id, status: 'BASELINE', started_at: '2026-01-01T00:00:00Z' });
    await repo.logRun({ site_id: site1.id, status: 'CHANGED', started_at: '2026-01-02T00:00:00Z' });
    await repo.logRun({ site_id: site2.id, status: 'FETCH_ERROR', started_at: '2026-01-01T00:00:00Z' });

    result = await repo.listSitesWithLatestRun();
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(site1.id);
    expect(result[0].latestRun?.status).toBe('CHANGED');
    expect(result[1].id).toBe(site2.id);
    expect(result[1].latestRun?.status).toBe('FETCH_ERROR');
  });

  it('listPostingsWithSiteNames attaches site name and url', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    await repo.insertPostingIfNew(site.id, { title: 'Intern A' });

    const result = await repo.listPostingsWithSiteNames();
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Intern A');
    expect(result[0].siteName).toBe('Test Site');
    expect(result[0].siteUrl).toBe('https://test.com');
  });

  it('listPostingsWithSiteNames handles missing site', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });

    await repo.insertPostingIfNew(site.id, { title: 'Intern A' });

    const result = await repo.listPostingsWithSiteNames({ limit: 1 });
    expect(result).toHaveLength(1);
    expect(result[0].siteName).toBe('Test Site');
  });

  it('listPostingsWithSiteNames flags a posting that left the page', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Test Site', url: 'https://test.com' });
    await repo.insertPostingIfNew(site.id, { title: 'Intern A' });
    await repo.insertPostingIfNew(site.id, { title: 'Intern B' });

    await repo.upsertSnapshot(site.id, 'h1', 'Careers\nIntern A\nIntern B');
    let result = await repo.listPostingsWithSiteNames();
    expect(result.every((p) => p.stillListed)).toBe(true);

    await repo.upsertSnapshot(site.id, 'h2', 'Careers\nIntern B');
    result = await repo.listPostingsWithSiteNames();
    expect(result.find((p) => p.title === 'Intern A')?.stillListed).toBe(false);
    expect(result.find((p) => p.title === 'Intern B')?.stillListed).toBe(true);
  });
});
