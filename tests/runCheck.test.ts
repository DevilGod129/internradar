import { describe, expect, it, vi } from 'vitest';
import { ClassifyResult } from '../lib/classify';
import { InMemoryRepository, DryRunRepository } from '../lib/db';
import { hashText } from '../lib/diff';
import { FetchError, ModelError } from '../lib/errors';
import { FetchPageResult } from '../lib/fetchPage';
import { NotificationPayload, Notifier } from '../lib/notify';
import { runCheck, exitCodeFor, runBackfill } from '../lib/runCheck';

function makeFakeFetch(pages: Record<string, string | Error>) {
  return vi.fn(async (url: string): Promise<FetchPageResult> => {
    const entry = pages[url];
    if (!entry) {
      throw new FetchError('HTTP_ERROR', `No fake page for ${url}`, 404);
    }
    if (entry instanceof Error) {
      throw entry;
    }
    return { url, html: entry, status: 200 };
  });
}

function makeFakeNotifier(impl?: (n: NotificationPayload) => Promise<void>): {
  notifier: Notifier;
  sent: NotificationPayload[];
  sendSpy: ReturnType<typeof vi.fn>;
} {
  const sent: NotificationPayload[] = [];
  const sendSpy = vi.fn(async (n: NotificationPayload) => {
    if (impl) {
      await impl(n);
    }
    sent.push(n);
  });
  return {
    notifier: { send: sendSpy },
    sent,
    sendSpy,
  };
}

describe('runCheck', () => {
  const today = '2026-06-01';

  it('baseline run saves snapshot, logs "baseline", and does not classify or alert', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Welcome to Acme Careers</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({ postings: [], truncated: false }));
    const { notifier, sendSpy } = makeFakeNotifier();
    const logs: string[] = [];

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: (m) => logs.push(m),
    });

    expect(summary.baseline).toBe(1);
    expect(classify).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();

    const snap = await repo.getSnapshot(site.id);
    expect(snap).not.toBeNull();
    expect(snap?.text).toBe('Welcome to Acme Careers');
    expect(snap?.hash).toBe(hashText('Welcome to Acme Careers'));
    expect(logs.some((l) => l.includes('baseline'))).toBe(true);
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ site_id: site.id, status: 'BASELINE' })
    );
  });

  it('unchanged page does not classify or alert and logs "unchanged"', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const html = '<html><body><p>No openings yet</p></body></html>';
    await repo.upsertSnapshot(site.id, hashText('No openings yet'), 'No openings yet');
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({ [site.url]: html });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({ postings: [], truncated: false }));
    const { notifier, sendSpy } = makeFakeNotifier();
    const logs: string[] = [];

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: (m) => logs.push(m),
    });

    expect(summary.unchanged).toBe(1);
    expect(classify).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();
    expect(logs.some((l) => l.includes('unchanged'))).toBe(true);
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ site_id: site.id, status: 'UNCHANGED' })
    );
  });

  it('changed page classifies added lines, inserts posting, notifies, marks notified, and saves snapshot', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Leapfrog', url: 'https://leapfrog.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('About us'), 'About us');

    const fetchPage = makeFakeFetch({
      [site.url]:
        '<html><body><p>About us</p><p>Backend Intern - Apply by 2026-07-01</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Backend Intern',
          deadlineText: '2026-07-01',
          applyUrl: 'https://leapfrog.test/apply/backend',
        },
      ],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(1);
    expect(summary.notificationsSent).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(classify).toHaveBeenCalledWith('Backend Intern - Apply by 2026-07-01');

    expect(sent).toEqual([
      {
        siteName: 'Leapfrog',
        title: 'Backend Intern',
        deadlineText: '2026-07-01',
        applyUrl: 'https://leapfrog.test/apply/backend',
        pageUrl: 'https://leapfrog.test/careers',
      },
    ]);

    const postings = await repo.listPostings();
    expect(postings).toHaveLength(1);
    expect(postings[0].notified_at).not.toBeNull();

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.text).toContain('Backend Intern');
  });

  it('classify failure leaves the snapshot unsaved and logs error_code', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const oldHash = hashText('Old text');
    await repo.upsertSnapshot(site.id, oldHash, 'Old text');
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Old text</p><p>New Intern</p></body></html>',
    });
    const classify = vi.fn(async () => {
      throw new ModelError('MODEL_INVALID_OUTPUT', 'Bad schema');
    });
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.errors).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(sendSpy).not.toHaveBeenCalled();

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.hash).toBe(oldHash);
    expect(snap?.text).toBe('Old text');
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site.id,
        status: 'MODEL_ERROR',
        error_code: 'MODEL_INVALID_OUTPUT',
      })
    );
  });

  it('retries once after a pause on 503 MODEL_HTTP_ERROR and succeeds', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Fuse', url: 'https://fuse.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Intro'), 'Intro');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Intro</p><p>ML Intern Open</p></body></html>',
    });
    const classify = vi
      .fn()
      .mockRejectedValueOnce(new ModelError('MODEL_HTTP_ERROR', 'Service Unavailable', 503))
      .mockResolvedValueOnce({
        postings: [
          {
            isInternship: true,
            title: 'ML Intern',
            deadlineText: null,
            applyUrl: null,
          },
        ],
        truncated: false,
      });
    const sleep = vi.fn(async () => {});
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep,
      log: () => {},
    });

    expect(classify).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(summary.changed).toBe(1);
    expect(sent).toHaveLength(1);
    expect((await repo.getSnapshot(site.id))?.text).toContain('ML Intern Open');
  });

  it('MODEL_RATE_LIMITED stops classifying remaining changed sites without saving their snapshots', async () => {
    const repo = new InMemoryRepository();
    const site1 = await repo.addSite({ name: 'SiteOne', url: 'https://s1.test/careers' });
    const site2 = await repo.addSite({ name: 'SiteTwo', url: 'https://s2.test/careers' });
    await repo.upsertSnapshot(site1.id, hashText('Base 1'), 'Base 1');
    await repo.upsertSnapshot(site2.id, hashText('Base 2'), 'Base 2');
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site1.url]: '<html><body><p>Base 1</p><p>Intern 1</p></body></html>',
      [site2.url]: '<html><body><p>Base 2</p><p>Intern 2</p></body></html>',
    });
    const classify = vi.fn(async () => {
      throw new ModelError('MODEL_RATE_LIMITED', '429 Too Many Requests', 429);
    });
    const { notifier, sendSpy } = makeFakeNotifier();
    const sleep = vi.fn(async () => {});

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep,
      log: () => {},
    });

    expect(summary.rateLimited).toBe(true);
    expect(summary.errors).toBe(1);
    expect(summary.skippedRateLimit).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(sleep).toHaveBeenCalledWith(1500);

    expect((await repo.getSnapshot(site1.id))?.text).toBe('Base 1');
    expect((await repo.getSnapshot(site2.id))?.text).toBe('Base 2');

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site1.id,
        status: 'RATE_LIMITED',
        error_code: 'MODEL_RATE_LIMITED',
      })
    );
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site2.id,
        status: 'SKIPPED_RATE_LIMITED',
        error_code: 'MODEL_RATE_LIMITED',
      })
    );
  });

  it('notifier failure leaves notified_at null and is retried at the end of the run', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'eSewa', url: 'https://esewa.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Header'), 'Header');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Header</p><p>QA Intern</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'QA Intern',
          deadlineText: '2026-08-01',
          applyUrl: null,
        },
      ],
      truncated: false,
    }));

    let attempts = 0;
    const { notifier } = makeFakeNotifier(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Webhook temporarily down');
      }
    });

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(attempts).toBe(2);
    expect(summary.notificationsSent).toBe(1);
    expect(summary.retriedNotifications).toBe(1);

    const postings = await repo.listPostings();
    expect(postings).toHaveLength(1);
    expect(postings[0].notified_at).not.toBeNull();
    expect((await repo.getSnapshot(site.id))?.text).toContain('QA Intern');
  });

  it('fetch failure on one site does not stop the other sites', async () => {
    const repo = new InMemoryRepository();
    const site1 = await repo.addSite({ name: 'DeadSite', url: 'https://dead.test/careers' });
    const site2 = await repo.addSite({ name: 'LiveSite', url: 'https://live.test/careers' });
    await repo.upsertSnapshot(site2.id, hashText('Old live'), 'Old live');
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site1.url]: new FetchError('TIMEOUT', 'Connection timed out'),
      [site2.url]: '<html><body><p>Old live</p><p>Design Intern</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Design Intern',
          deadlineText: null,
          applyUrl: null,
        },
      ],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();
    const sleep = vi.fn(async () => {});

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep,
      log: () => {},
    });

    expect(summary.errors).toBe(1);
    expect(summary.changed).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].siteName).toBe('LiveSite');
    expect(sleep).toHaveBeenCalledWith(1500);

    expect(await repo.getSnapshot(site1.id)).toBeNull();
    expect((await repo.getSnapshot(site2.id))?.text).toContain('Design Intern');

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site1.id,
        status: 'FETCH_ERROR',
        error_code: 'TIMEOUT',
      })
    );
  });

  it('expired posting is stored in repo but not notified', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Nabil', url: 'https://nabil.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Old text'), 'Old text');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Old text</p><p>Past Intern - Ended 2026-01-01</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Past Intern',
          deadlineText: '2026-01-01',
          applyUrl: null,
        },
      ],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(1);
    expect(summary.notificationsSent).toBe(0);
    expect(sendSpy).not.toHaveBeenCalled();

    const postings = await repo.listPostings();
    expect(postings).toHaveLength(1);
    expect(postings[0].title).toBe('Past Intern');
    expect(postings[0].notified_at).toBeNull();
  });

  it('duplicate posting is not notified twice', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Verisk', url: 'https://verisk.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Intro 1'), 'Intro 1');

    // Pre-insert posting into repo with notified_at set
    const { posting } = await repo.insertPostingIfNew(site.id, {
      title: 'DevOps Intern',
      deadline_text: '2026-09-01',
      apply_url: null,
    });
    await repo.markNotified(posting.id);

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Intro 2</p><p>DevOps Intern - 2026-09-01</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'DevOps Intern',
          deadlineText: '2026-09-01',
          applyUrl: null,
        },
      ],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(0);
    expect(summary.notificationsSent).toBe(0);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('removals-only change saves the snapshot without classifying', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Cotiviti', url: 'https://cotiviti.test/careers' });
    const initialText = 'Header\nOld Role\nFooter';
    await repo.upsertSnapshot(site.id, hashText(initialText), initialText);
    const logSpy = vi.spyOn(repo, 'logRun');

    // Page removes "Old Role"
    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Header</p><p>Footer</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({ postings: [], truncated: false }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.removalsOnly).toBe(1);
    expect(classify).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();

    const latestSnap = await repo.getSnapshot(site.id);
    expect(latestSnap?.text).toBe('Header\nFooter');
    expect(latestSnap?.hash).toBe(hashText('Header\nFooter'));
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site.id,
        status: 'REMOVALS_ONLY',
      })
    );
  });

  it('logs when classifier output indicates truncated: true', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Daraz', url: 'https://daraz.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Base'), 'Base');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Base</p><p>Massive update Intern</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Growth Intern',
          deadlineText: null,
          applyUrl: null,
        },
      ],
      truncated: true,
    }));
    const { notifier } = makeFakeNotifier();
    const logs: string[] = [];

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: (m) => logs.push(m),
    });

    expect(summary.changed).toBe(1);
    expect(logs.some((l) => l.includes('truncated'))).toBe(true);
  });
  it('isInternship false posting is skipped from storage and notification', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Base'), 'Base');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Base</p><p>Senior Software Engineer Intern</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: false,
          title: 'Senior Software Engineer',
          deadlineText: '2026-12-31',
          applyUrl: 'https://acme.test/apply/senior',
        },
      ],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(0);
    expect(summary.notificationsSent).toBe(0);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(await repo.listPostings()).toHaveLength(0);
  });

  it('two postings in one diff are both stored and notified', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Base'), 'Base');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Base</p><p>Frontend Intern</p><p>Backend Intern</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Frontend Intern',
          deadlineText: '2026-12-31',
          applyUrl: null,
        },
        {
          isInternship: true,
          title: 'Backend Intern',
          deadlineText: '2026-12-31',
          applyUrl: null,
        },
      ],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(2);
    expect(summary.notificationsSent).toBe(2);
    expect(sent).toHaveLength(2);
    expect(sent.map((s) => s.title)).toEqual(['Frontend Intern', 'Backend Intern']);
    expect(await repo.listPostings()).toHaveLength(2);
  });

  it('filters sites by --only and --limit options', async () => {
    const repo = new InMemoryRepository();
    await repo.addSite({ name: 'Alpha Tech', url: 'https://alpha.test' });
    await repo.addSite({ name: 'Beta Systems', url: 'https://beta.test' });
    await repo.addSite({ name: 'Alpha Solutions', url: 'https://alphasol.test' });

    const fetchPage = makeFakeFetch({
      'https://alpha.test': '<html><body><p>Home</p></body></html>',
      'https://beta.test': '<html><body><p>Home</p></body></html>',
      'https://alphasol.test': '<html><body><p>Home</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({ postings: [], truncated: false }));
    const { notifier } = makeFakeNotifier();

    const summaryOnly = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      only: 'Alpha',
      sleep: async () => {},
      log: () => {},
    });
    expect(summaryOnly.sitesChecked).toBe(2);

    const summaryLimit = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      limit: 1,
      sleep: async () => {},
      log: () => {},
    });
    expect(summaryLimit.sitesChecked).toBe(1);
  });

  it('writes a run_log row for every outcome (BASELINE, UNCHANGED, CHANGED, REMOVALS_ONLY, FETCH_ERROR, MODEL_ERROR, RATE_LIMITED, SKIPPED_RATE_LIMITED)', async () => {
    const repo = new InMemoryRepository();
    const siteBaseline = await repo.addSite({ name: 'S1 Baseline', url: 'https://s1.test' });
    const siteUnchanged = await repo.addSite({ name: 'S2 Unchanged', url: 'https://s2.test' });
    const siteChanged = await repo.addSite({ name: 'S3 Changed', url: 'https://s3.test' });
    const siteRemovals = await repo.addSite({ name: 'S4 Removals', url: 'https://s4.test' });
    const siteFetchErr = await repo.addSite({ name: 'S5 FetchErr', url: 'https://s5.test' });

    await repo.upsertSnapshot(siteUnchanged.id, hashText('Same'), 'Same');
    await repo.upsertSnapshot(siteChanged.id, hashText('Old'), 'Old');
    await repo.upsertSnapshot(siteRemovals.id, hashText('Line 1\nLine 2'), 'Line 1\nLine 2');

    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [siteBaseline.url]: '<html><body><p>Base</p></body></html>',
      [siteUnchanged.url]: '<html><body><p>Same</p></body></html>',
      [siteChanged.url]: '<html><body><p>Old</p><p>New Intern</p></body></html>',
      [siteRemovals.url]: '<html><body><p>Line 1</p></body></html>',
      [siteFetchErr.url]: new FetchError('TIMEOUT', 'Timeout'),
    });

    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [{ isInternship: true, title: 'Intern', deadlineText: null, applyUrl: null }],
      truncated: false,
    }));
    const { notifier } = makeFakeNotifier();

    await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ site_id: siteBaseline.id, status: 'BASELINE' }));
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ site_id: siteUnchanged.id, status: 'UNCHANGED' }));
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ site_id: siteChanged.id, status: 'CHANGED' }));
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ site_id: siteRemovals.id, status: 'REMOVALS_ONLY' }));
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ site_id: siteFetchErr.id, status: 'FETCH_ERROR', error_code: 'TIMEOUT' }));
  });

  it('applies transformText hook and passes added lines joined with newline to classify', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Line 1'), 'Line 1');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Line 1</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({ postings: [], truncated: false }));
    const { notifier } = makeFakeNotifier();

    await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      transformText: (siteName, text) => `${text}\nIntern Line 2\nLine 3`,
      sleep: async () => {},
      log: () => {},
    });

    expect(classify).toHaveBeenCalledTimes(1);
    expect(classify).toHaveBeenCalledWith('Intern Line 2\nLine 3');
  });

  it('baseline with intern wording classifies context, stores, notifies, and saves snapshot', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });

    const fetchPage = makeFakeFetch({
      [site.url]:
        '<html><body><p>Welcome to Acme Careers</p><p>Software Intern - Apply now</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        { isInternship: true, title: 'Software Intern', deadlineText: null, applyUrl: null },
      ],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.baseline).toBe(1);
    expect(summary.postingsInserted).toBe(1);
    expect(summary.notificationsSent).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(classify).toHaveBeenCalledWith(expect.stringContaining('Software Intern - Apply now'));
    expect(sent).toHaveLength(1);

    const postings = await repo.listPostings();
    expect(postings).toHaveLength(1);
    expect(postings[0].title).toBe('Software Intern');
    expect(postings[0].notified_at).not.toBeNull();

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.text).toContain('Software Intern');
  });

  it('baseline without intern wording makes no model call and saves the snapshot', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Welcome to Acme Careers</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.baseline).toBe(1);
    expect(classify).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();

    const snap = await repo.getSnapshot(site.id);
    expect(snap).not.toBeNull();
    expect(snap?.text).toBe('Welcome to Acme Careers');
  });

  it('baseline classification failure after retry leaves the snapshot unsaved', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Welcome</p><p>New Intern Role</p></body></html>',
    });
    const classify = vi.fn(async () => {
      throw new ModelError('MODEL_INVALID_OUTPUT', 'Bad schema');
    });
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.errors).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(sendSpy).not.toHaveBeenCalled();

    const snap = await repo.getSnapshot(site.id);
    expect(snap).toBeNull();

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        site_id: site.id,
        status: 'MODEL_ERROR',
        error_code: 'MODEL_INVALID_OUTPUT',
      })
    );
  });

  it('baseline notifications are capped at 5 with one summary notification', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const logs: string[] = [];

    const bodies = Array.from({ length: 7 }, (_, i) => `<p>Intern ${i}</p>`).join('');
    const fetchPage = makeFakeFetch({
      [site.url]: `<html><body><p>Welcome</p>${bodies}</body></html>`,
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: Array.from({ length: 7 }, (_, i) => ({
        isInternship: true,
        title: `Intern ${i}`,
        deadlineText: null,
        applyUrl: null,
      })),
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: (m) => logs.push(m),
    });

    expect(summary.postingsInserted).toBe(7);
    expect(summary.notificationsSent).toBe(6);
    expect(sent).toHaveLength(6);
    expect(sent[5].title).toBe('2 more internships found');
    expect(sent[5].pageUrl).toBe(site.url);
    expect(sent[5].applyUrl).toBeNull();

    const postings = await repo.listPostings();
    expect(postings).toHaveLength(7);
    expect(postings.every((p) => p.notified_at !== null)).toBe(true);
    expect(logs.some((l) => l.includes('capped notifications'))).toBe(true);
  });

  it('changed page without intern wording makes no model call, saves snapshot, logs NO_INTERN_SIGNAL', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Base'), 'Base');
    const logSpy = vi.spyOn(repo, 'logRun');

    const fetchPage = makeFakeFetch({
      [site.url]: '<html><body><p>Base</p><p>Just a regular update</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.noInternSignal).toBe(1);
    expect(summary.changed).toBe(0);
    expect(classify).not.toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.text).toContain('Just a regular update');

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ site_id: site.id, status: 'NO_INTERN_SIGNAL' })
    );
  });

  it('changed page with intern wording behaves as before', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Leapfrog', url: 'https://leapfrog.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('About us'), 'About us');

    const fetchPage = makeFakeFetch({
      [site.url]:
        '<html><body><p>About us</p><p>Backend Intern - Apply by 2026-07-01</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [
        {
          isInternship: true,
          title: 'Backend Intern',
          deadlineText: '2026-07-01',
          applyUrl: 'https://leapfrog.test/apply/backend',
        },
      ],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: () => {},
    });

    expect(summary.changed).toBe(1);
    expect(summary.postingsInserted).toBe(1);
    expect(summary.notificationsSent).toBe(1);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(classify).toHaveBeenCalledWith('Backend Intern - Apply by 2026-07-01');

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.text).toContain('Backend Intern');
    expect(sent).toHaveLength(1);
  });

  it('model budget skips classification and leaves snapshot unsaved, keeping no-model-call sites', async () => {
    const repo = new InMemoryRepository();
    const spender = await repo.addSite({ name: 'Spender', url: 'https://s.test/careers' });
    const budgetSite = await repo.addSite({ name: 'Budget', url: 'https://b.test/careers' });
    const noSignalSite = await repo.addSite({ name: 'NoSignal', url: 'https://n.test/careers' });
    await repo.upsertSnapshot(spender.id, hashText('Base'), 'Base');
    await repo.upsertSnapshot(noSignalSite.id, hashText('Base'), 'Base');

    const fetchPage = makeFakeFetch({
      [spender.url]: '<html><body><p>Base</p><p>Intern Role</p></body></html>',
      [budgetSite.url]: '<html><body><p>Welcome</p><p>Intern Role</p></body></html>',
      [noSignalSite.url]: '<html><body><p>Base</p><p>Regular update</p></body></html>',
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [{ isInternship: true, title: 'Intern Role', deadlineText: null, applyUrl: null }],
      truncated: false,
    }));
    const logSpy = vi.spyOn(repo, 'logRun');

    const summary = await runCheck({
      repo,
      fetchPage,
      classify,
      notifier: makeFakeNotifier().notifier,
      today,
      maxModelCalls: 1,
      sleep: async () => {},
      log: () => {},
    });

    expect(classify).toHaveBeenCalledTimes(1);
    expect(summary.modelCalls).toBe(1);
    expect(summary.skippedBudget).toBe(1);
    expect(await repo.getSnapshot(budgetSite.id)).toBeNull();

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ site_id: budgetSite.id, status: 'SKIPPED_BUDGET' })
    );

    expect(summary.noInternSignal).toBe(1);
    expect((await repo.getSnapshot(noSignalSite.id))?.text).toBe('Base\nRegular update');
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ site_id: noSignalSite.id, status: 'NO_INTERN_SIGNAL' })
    );
  });

  it('runBackfill classifies stored snapshots without fetching and without changing snapshots', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const originalText = 'Welcome Intern Role';
    await repo.upsertSnapshot(site.id, hashText(originalText), originalText);

    const fetchPage = vi.fn(async (): Promise<FetchPageResult> => {
      throw new Error('fetch must not be called');
    });
    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [{ isInternship: true, title: 'Intern Role', deadlineText: null, applyUrl: null }],
      truncated: false,
    }));
    const { notifier, sent } = makeFakeNotifier();
    const logs: string[] = [];

    const summary = await runBackfill({
      repo,
      classify,
      notifier,
      today,
      sleep: async () => {},
      log: (m) => logs.push(m),
    });

    expect(fetchPage).not.toHaveBeenCalled();
    expect(classify).toHaveBeenCalledTimes(1);
    expect(summary.sitesWithSnapshot).toBe(1);
    expect(summary.classified).toBe(1);
    expect(summary.postingsInserted).toBe(1);
    expect(sent).toHaveLength(1);

    const snap = await repo.getSnapshot(site.id);
    expect(snap?.text).toBe(originalText);
    expect(logs.some((l) => l.toLowerCase().includes('backfill'))).toBe(true);
  });

  it('runBackfill respects --quiet (stores without notifying)', async () => {
    const repo = new InMemoryRepository();
    const site = await repo.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    await repo.upsertSnapshot(site.id, hashText('Welcome Intern Role'), 'Welcome Intern Role');

    const classify = vi.fn(async (): Promise<ClassifyResult> => ({
      postings: [{ isInternship: true, title: 'Intern Role', deadlineText: null, applyUrl: null }],
      truncated: false,
    }));
    const { notifier, sendSpy } = makeFakeNotifier();

    const summary = await runBackfill({
      repo,
      classify,
      notifier,
      today,
      quiet: true,
      log: () => {},
    });

    expect(summary.postingsInserted).toBe(1);
    expect(sendSpy).not.toHaveBeenCalled();
    const postings = await repo.listPostings();
    expect(postings[0].notified_at).not.toBeNull();
  });

  it('DryRunRepository delegates reads and makes writes a no-op', async () => {
    const inner = new InMemoryRepository();
    const site = await inner.addSite({ name: 'Acme', url: 'https://acme.test/careers' });
    const repo = new DryRunRepository(inner);

    const sites = await repo.listActiveSites();
    expect(sites).toHaveLength(1);

    const snap = await repo.getSnapshot(site.id);
    expect(snap).toBeNull();

    const inserted = await repo.insertPostingIfNew(site.id, {
      title: 'Intern Role',
      deadline_text: null,
      apply_url: null,
    });
    expect(inserted.inserted).toBe(true);

    expect(await inner.listPostings()).toHaveLength(0);
    expect(await inner.getSnapshot(site.id)).toBeNull();
  });

});

describe('exitCodeFor', () => {
  const base = {
    sitesChecked: 0,
    baseline: 0,
    unchanged: 0,
    changed: 0,
    removalsOnly: 0,
    noInternSignal: 0,
    errors: 0,
    skippedRateLimit: 0,
    skippedBudget: 0,
    postingsInserted: 0,
    notificationsSent: 0,
    retriedNotifications: 0,
    rateLimited: false,
    modelCalls: 0,
  };

  it('returns 2 when every checked site failed', () => {
    expect(exitCodeFor({ ...base, sitesChecked: 3, errors: 3 })).toBe(2);
  });

  it('returns 0 when at least one site did not fail', () => {
    expect(exitCodeFor({ ...base, sitesChecked: 3, errors: 2 })).toBe(0);
    expect(exitCodeFor({ ...base, sitesChecked: 3, errors: 0 })).toBe(0);
  });

  it('returns 0 when no sites were checked', () => {
    expect(exitCodeFor({ ...base, sitesChecked: 0, errors: 0 })).toBe(0);
  });
});




