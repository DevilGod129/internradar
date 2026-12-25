import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  dedupeKey,
  isStillListed,
  NewPosting,
  PostingRow,
  PostingWithSite,
  Repository,
  RunLogEntry,
  RunLogRow,
  SiteRow,
  SiteWithLatestRun,
  SnapshotRow,
} from './db';

export class SupabaseRepository implements Repository {
  private client: SupabaseClient;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      throw new Error(
        'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'
      );
    }

    this.client = createClient(url, key, {
      auth: {
        persistSession: false,
      },
    });
  }

  async getSite(id: string): Promise<SiteRow | null> {
    const { data, error } = await this.client
      .from('sites')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async listActiveSites(): Promise<SiteRow[]> {
    const { data, error } = await this.client
      .from('sites')
      .select('*')
      .eq('active', true)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data ?? [];
  }

  async listSites(): Promise<SiteRow[]> {
    const { data, error } = await this.client
      .from('sites')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data ?? [];
  }

  async addSite(site: { name: string; url: string }): Promise<SiteRow> {
    const { data, error } = await this.client
      .from('sites')
      .insert({
        name: site.name,
        url: site.url,
        active: true,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async setSiteActive(id: string, active: boolean): Promise<SiteRow | null> {
    const { data, error } = await this.client
      .from('sites')
      .update({ active })
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async getSnapshot(siteId: string): Promise<SnapshotRow | null> {
    const { data, error } = await this.client
      .from('snapshots')
      .select('*')
      .eq('site_id', siteId)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async upsertSnapshot(siteId: string, hash: string, text: string): Promise<SnapshotRow> {
    const { data, error } = await this.client
      .from('snapshots')
      .upsert(
        {
          site_id: siteId,
          hash,
          text,
          fetched_at: new Date().toISOString(),
        },
        { onConflict: 'site_id' }
      )
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async insertPostingIfNew(
    siteId: string,
    posting: NewPosting
  ): Promise<{ inserted: boolean; posting: PostingRow }> {
    const dk = dedupeKey(posting);
    const title = (posting.title ?? '').normalize('NFKC').trim() || 'Untitled internship';

    const { data, error } = await this.client
      .from('postings')
      .upsert(
        {
          site_id: siteId,
          title,
          deadline_text: posting.deadline_text ?? null,
          apply_url: posting.apply_url ?? null,
          dedupe_key: dk,
        },
        {
          onConflict: 'site_id,dedupe_key',
          ignoreDuplicates: true,
        }
      )
      .select();

    if (error) throw error;

    if (data && data.length > 0) {
      return { inserted: true, posting: data[0] };
    }

    // Secondary fetch when ignoreDuplicates skipped insert
    const { data: existing, error: fetchError } = await this.client
      .from('postings')
      .select('*')
      .eq('site_id', siteId)
      .eq('dedupe_key', dk)
      .single();

    if (fetchError) throw fetchError;
    return { inserted: false, posting: existing };
  }

  async markNotified(postingId: string): Promise<PostingRow | null> {
    const { data, error } = await this.client
      .from('postings')
      .update({ notified_at: new Date().toISOString() })
      .eq('id', postingId)
      .select()
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async listPostings(opts?: { limit?: number }): Promise<PostingRow[]> {
    let query = this.client
      .from('postings')
      .select('*')
      .order('first_seen_at', { ascending: false });

    if (opts?.limit !== undefined) {
      query = query.limit(opts.limit);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  }

  async listUnnotifiedPostings(): Promise<PostingRow[]> {
    const { data, error } = await this.client
      .from('postings')
      .select('*')
      .is('notified_at', null)
      .order('first_seen_at', { ascending: false });

    if (error) throw error;
    return data ?? [];
  }

  async logRun(entry: RunLogEntry): Promise<RunLogRow> {
    const { data, error } = await this.client
      .from('run_log')
      .insert({
        site_id: entry.site_id,
        started_at: entry.started_at ?? new Date().toISOString(),
        status: entry.status,
        error_code: entry.error_code ?? null,
        message: entry.message ?? null,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  async listSitesWithLatestRun(): Promise<SiteWithLatestRun[]> {
    const { data, error } = await this.client
      .from('sites')
      .select('*, run_log(*)')
      .order('created_at', { ascending: true });

    if (error) throw error;
    const sites = (data ?? []) as Array<SiteRow & { run_log: RunLogRow[] }>;

    return sites.map((site) => {
      const logs = site.run_log ?? [];
      const latest = logs.reduce<RunLogRow | null>((best, log) => {
        if (!best) return log;
        if (log.started_at > best.started_at) return log;
        if (log.started_at === best.started_at && log.id > best.id) return log;
        return best;
      }, null);
      return {
        ...site,
        latestRun: latest ?? null,
      };
    });
  }

  async listPostingsWithSiteNames(
    opts?: { limit?: number }
  ): Promise<PostingWithSite[]> {
    let query = this.client
      .from('postings')
      .select('*, sites(name, url)')
      .order('first_seen_at', { ascending: false });

    if (opts?.limit !== undefined) {
      query = query.limit(opts.limit);
    }

    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as Array<
      PostingRow & { sites: { name: string; url: string } | null }
    >;

    const siteIds = [...new Set(rows.map((r) => r.site_id))];
    const textBySite = new Map<string, string>();
    if (siteIds.length > 0) {
      const { data: snaps, error: snapError } = await this.client
        .from('snapshots')
        .select('site_id, text')
        .in('site_id', siteIds);
      if (snapError) throw snapError;
      for (const s of snaps ?? []) textBySite.set(s.site_id, s.text);
    }

    return rows.map((row) => {
      const { sites, ...postingRow } = row;
      return {
        ...postingRow,
        siteName: sites?.name ?? 'Unknown site',
        siteUrl: sites?.url ?? '',
        stillListed: isStillListed(row.title, textBySite.get(row.site_id)),
      };
    });
  }
}
