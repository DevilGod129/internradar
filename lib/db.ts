import { randomUUID } from 'crypto';

export interface SiteRow {
  id: string;
  name: string;
  url: string;
  active: boolean;
  created_at: string;
}

export interface SnapshotRow {
  site_id: string;
  hash: string;
  text: string;
  fetched_at: string;
}

export interface PostingRow {
  id: string;
  site_id: string;
  title: string;
  deadline_text: string | null;
  apply_url: string | null;
  dedupe_key: string;
  first_seen_at: string;
  notified_at: string | null;
}

export interface RunLogRow {
  id: string;
  site_id: string | null;
  started_at: string;
  status: string;
  error_code: string | null;
  message: string | null;
}

export interface NewPosting {
  title: string;
  deadline_text?: string | null;
  apply_url?: string | null;
}

export interface RunLogEntry {
  site_id: string | null;
  started_at?: string;
  status: string;
  error_code?: string | null;
  message?: string | null;
}

/** A site joined with its most recent run log (may be null if never run). */
export interface SiteWithLatestRun extends SiteRow {
  latestRun: RunLogRow | null;
}

/** A posting joined with the name/url of its site. */
export interface PostingWithSite extends PostingRow {
  siteName: string;
  siteUrl: string;
  /** False when the title no longer appears in the site's latest saved page text. */
  stillListed: boolean;
}

export interface Repository {
  getSite(id: string): Promise<SiteRow | null>;
  listActiveSites(): Promise<SiteRow[]>;
  listSites(): Promise<SiteRow[]>;
  addSite(site: { name: string; url: string }): Promise<SiteRow>;
  setSiteActive(id: string, active: boolean): Promise<SiteRow | null>;

  getSnapshot(siteId: string): Promise<SnapshotRow | null>;
  upsertSnapshot(siteId: string, hash: string, text: string): Promise<SnapshotRow>;

  insertPostingIfNew(siteId: string, posting: NewPosting): Promise<{ inserted: boolean; posting: PostingRow }>;
  markNotified(postingId: string): Promise<PostingRow | null>;
  listPostings(opts?: { limit?: number }): Promise<PostingRow[]>;
  listUnnotifiedPostings(): Promise<PostingRow[]>;

  /** Sites joined with their latest run log, ordered by created_at asc. */
  listSitesWithLatestRun(): Promise<SiteWithLatestRun[]>;
  /** Postings joined with site name/url, newest first_seen_at first. */
  listPostingsWithSiteNames(opts?: { limit?: number }): Promise<PostingWithSite[]>;

  logRun(entry: RunLogEntry): Promise<RunLogRow>;
}

export function dedupeKey(posting: { title?: string | null; deadline_text?: string | null }): string {
  const rawTitle = (posting.title ?? '').normalize('NFKC').trim();
  const cleanTitle = (rawTitle || 'Untitled internship').toLowerCase().replace(/\s+/g, ' ');

  const rawDeadline = (posting.deadline_text ?? '').normalize('NFKC').trim();
  const cleanDeadline = rawDeadline.toLowerCase().replace(/\s+/g, ' ');

  return `${cleanTitle}|${cleanDeadline}`;
}

function wordsOnly(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/**
 * True while the posting's title still appears (whole words, punctuation ignored) in the site's
 * latest saved page text. Unknown cases count as listed so a posting is never hidden by guesswork.
 * shortcut: a title the model reworded will read as "no longer listed"; upgrade by storing the source line.
 */
export function isStillListed(title: string, snapshotText: string | null | undefined): boolean {
  if (!snapshotText) return true;
  const t = wordsOnly(title.replace(/\s*\(unverified\)\s*$/i, ''));
  if (!t || t === 'untitled internship') return true;
  return ` ${wordsOnly(snapshotText)} `.includes(` ${t} `);
}

export class InMemoryRepository implements Repository {
  private sites: Map<string, SiteRow> = new Map();
  private snapshots: Map<string, SnapshotRow> = new Map();
  private postings: Map<string, PostingRow> = new Map();
  private runLogs: RunLogRow[] = [];

  async getSite(id: string): Promise<SiteRow | null> {
    return this.sites.get(id) ?? null;
  }

  async listActiveSites(): Promise<SiteRow[]> {
    return Array.from(this.sites.values())
      .filter((s) => s.active)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async listSites(): Promise<SiteRow[]> {
    return Array.from(this.sites.values()).sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async addSite(site: { name: string; url: string }): Promise<SiteRow> {
    const row: SiteRow = {
      id: randomUUID(),
      name: site.name,
      url: site.url,
      active: true,
      created_at: new Date().toISOString(),
    };
    this.sites.set(row.id, row);
    return row;
  }

  async setSiteActive(id: string, active: boolean): Promise<SiteRow | null> {
    const site = this.sites.get(id);
    if (!site) return null;
    const updated = { ...site, active };
    this.sites.set(id, updated);
    return updated;
  }

  async getSnapshot(siteId: string): Promise<SnapshotRow | null> {
    return this.snapshots.get(siteId) ?? null;
  }

  async upsertSnapshot(siteId: string, hash: string, text: string): Promise<SnapshotRow> {
    const row: SnapshotRow = {
      site_id: siteId,
      hash,
      text,
      fetched_at: new Date().toISOString(),
    };
    this.snapshots.set(siteId, row);
    return row;
  }

  async insertPostingIfNew(siteId: string, posting: NewPosting): Promise<{ inserted: boolean; posting: PostingRow }> {
    const key = dedupeKey(posting);
    for (const existing of this.postings.values()) {
      if (existing.site_id === siteId && existing.dedupe_key === key) {
        return { inserted: false, posting: existing };
      }
    }

    const title = (posting.title ?? '').normalize('NFKC').trim() || 'Untitled internship';
    const row: PostingRow = {
      id: randomUUID(),
      site_id: siteId,
      title,
      deadline_text: posting.deadline_text ?? null,
      apply_url: posting.apply_url ?? null,
      dedupe_key: key,
      first_seen_at: new Date().toISOString(),
      notified_at: null,
    };
    this.postings.set(row.id, row);
    return { inserted: true, posting: row };
  }

  async markNotified(postingId: string): Promise<PostingRow | null> {
    const posting = this.postings.get(postingId);
    if (!posting) return null;
    const updated = { ...posting, notified_at: new Date().toISOString() };
    this.postings.set(postingId, updated);
    return updated;
  }

  async listPostings(opts?: { limit?: number }): Promise<PostingRow[]> {
    const list = Array.from(this.postings.values()).sort((a, b) =>
      b.first_seen_at.localeCompare(a.first_seen_at)
    );
    if (opts?.limit !== undefined) {
      return list.slice(0, opts.limit);
    }
    return list;
  }

  async listUnnotifiedPostings(): Promise<PostingRow[]> {
    return Array.from(this.postings.values())
      .filter((p) => p.notified_at === null)
      .sort((a, b) => b.first_seen_at.localeCompare(a.first_seen_at));
  }

  async logRun(entry: RunLogEntry): Promise<RunLogRow> {
    const row: RunLogRow = {
      id: randomUUID(),
      site_id: entry.site_id,
      started_at: entry.started_at ?? new Date().toISOString(),
      status: entry.status,
      error_code: entry.error_code ?? null,
      message: entry.message ?? null,
    };
    this.runLogs.push(row);
    return row;
  }

  async listSitesWithLatestRun(): Promise<SiteWithLatestRun[]> {
    const sites = await this.listSites();
    // Index run logs by site_id, keeping the latest started_at per site.
    const latestBySite = new Map<string, RunLogRow>();
    for (const log of this.runLogs) {
      if (!log.site_id) continue;
      const current = latestBySite.get(log.site_id);
      if (
        !current ||
        log.started_at > current.started_at ||
        (log.started_at === current.started_at && log.id > current.id)
      ) {
        latestBySite.set(log.site_id, log);
      }
    }
    return sites.map((site) => ({
      ...site,
      latestRun: latestBySite.get(site.id) ?? null,
    }));
  }

  async listPostingsWithSiteNames(
    opts?: { limit?: number }
  ): Promise<PostingWithSite[]> {
    const postings = await this.listPostings(opts);
    const result: PostingWithSite[] = [];
    for (const posting of postings) {
      const site = await this.getSite(posting.site_id);
      const snapshot = await this.getSnapshot(posting.site_id);
      result.push({
        ...posting,
        siteName: site?.name ?? 'Unknown site',
        siteUrl: site?.url ?? '',
        stillListed: isStillListed(posting.title, snapshot?.text),
      });
    }
    return result;
  }

  serialize(): string {
    return JSON.stringify({
      sites: Array.from(this.sites.entries()),
      snapshots: Array.from(this.snapshots.entries()),
      postings: Array.from(this.postings.entries()),
      runLogs: this.runLogs,
    });
  }

  static deserialize(json: string): InMemoryRepository {
    const repo = new InMemoryRepository();
    const data = JSON.parse(json);
    if (data.sites) repo.sites = new Map(data.sites);
    if (data.snapshots) repo.snapshots = new Map(data.snapshots);
    if (data.postings) repo.postings = new Map(data.postings);
    if (data.runLogs) repo.runLogs = data.runLogs;
    return repo;
  }
}

export class DryRunRepository implements Repository {
  constructor(private inner: Repository) {}

  getSite(id: string): Promise<SiteRow | null> {
    return this.inner.getSite(id);
  }

  listActiveSites(): Promise<SiteRow[]> {
    return this.inner.listActiveSites();
  }

  listSites(): Promise<SiteRow[]> {
    return this.inner.listSites();
  }

  addSite(site: { name: string; url: string }): Promise<SiteRow> {
    return Promise.resolve({
      id: randomUUID(),
      name: site.name,
      url: site.url,
      active: true,
      created_at: new Date().toISOString(),
    });
  }

  setSiteActive(id: string, active: boolean): Promise<SiteRow | null> {
    return this.inner.getSite(id).then((s) => (s ? { ...s, active } : null));
  }

  getSnapshot(siteId: string): Promise<SnapshotRow | null> {
    return this.inner.getSnapshot(siteId);
  }

  upsertSnapshot(siteId: string, hash: string, text: string): Promise<SnapshotRow> {
    return Promise.resolve({
      site_id: siteId,
      hash,
      text,
      fetched_at: new Date().toISOString(),
    });
  }

  insertPostingIfNew(
    siteId: string,
    posting: NewPosting
  ): Promise<{ inserted: boolean; posting: PostingRow }> {
    const title = (posting.title ?? '').normalize('NFKC').trim() || 'Untitled internship';
    const key = dedupeKey(posting);
    const row: PostingRow = {
      id: randomUUID(),
      site_id: siteId,
      title,
      deadline_text: posting.deadline_text ?? null,
      apply_url: posting.apply_url ?? null,
      dedupe_key: key,
      first_seen_at: new Date().toISOString(),
      notified_at: null,
    };
    return Promise.resolve({ inserted: true, posting: row });
  }

  markNotified(_postingId: string): Promise<PostingRow | null> {
    void _postingId;
    return Promise.resolve(null);
  }

  listPostings(opts?: { limit?: number }): Promise<PostingRow[]> {
    return this.inner.listPostings(opts);
  }

  listUnnotifiedPostings(): Promise<PostingRow[]> {
    return this.inner.listUnnotifiedPostings();
  }

  listSitesWithLatestRun(): Promise<SiteWithLatestRun[]> {
    return this.inner.listSitesWithLatestRun();
  }

  listPostingsWithSiteNames(opts?: { limit?: number }): Promise<PostingWithSite[]> {
    return this.inner.listPostingsWithSiteNames(opts);
  }

  logRun(entry: RunLogEntry): Promise<RunLogRow> {
    return Promise.resolve({
      id: randomUUID(),
      site_id: entry.site_id,
      started_at: entry.started_at ?? new Date().toISOString(),
      status: entry.status,
      error_code: entry.error_code ?? null,
      message: entry.message ?? null,
    });
  }
}
