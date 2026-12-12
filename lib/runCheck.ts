import { ClassifyResult } from './classify';
import { cleanText } from './cleanText';
import { Repository, SiteRow } from './db';
import { shouldAlert } from './deadline';
import { diffAdded, hashText } from './diff';
import { FetchError, ModelError } from './errors';
import { FetchPageResult } from './fetchPage';
import { Notifier } from './notify';

export interface RunCheckDeps {
  repo: Repository;
  fetchPage: (url: string) => Promise<FetchPageResult>;
  classify: (addedText: string) => Promise<ClassifyResult>;
  notifier: Notifier;
  today?: Date | string;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
  limit?: number;
  only?: string;
  sitePauseMs?: number;
  retryPauseMs?: number;
  transformText?: (siteName: string, text: string) => string;
}

export interface RunCheckSummary {
  sitesChecked: number;
  baseline: number;
  unchanged: number;
  changed: number;
  removalsOnly: number;
  errors: number;
  skippedRateLimit: number;
  postingsInserted: number;
  notificationsSent: number;
  retriedNotifications: number;
  rateLimited: boolean;
}

const DEFAULT_SITE_PAUSE_MS = 1500;
const DEFAULT_RETRY_PAUSE_MS = 2000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableModelError(err: unknown): err is ModelError {
  if (!(err instanceof ModelError)) return false;
  if (err.code === 'MODEL_TIMEOUT') return true;
  if (err.code === 'MODEL_HTTP_ERROR' && (err.status ?? 0) >= 500) return true;
  return false;
}

async function classifyWithRetry(
  classify: (addedText: string) => Promise<ClassifyResult>,
  addedText: string,
  sleep: (ms: number) => Promise<void>,
  retryPauseMs: number,
  log: (msg: string) => void,
  siteName: string
): Promise<ClassifyResult> {
  try {
    return await classify(addedText);
  } catch (err: unknown) {
    if (!isRetryableModelError(err)) {
      throw err;
    }
    log(`[${siteName}] transient model error (${err.code}); retrying once after ${retryPauseMs}ms`);
    await sleep(retryPauseMs);
    return await classify(addedText);
  }
}

export async function runCheck(deps: RunCheckDeps): Promise<RunCheckSummary> {
  const {
    repo,
    fetchPage,
    classify,
    notifier,
    today = new Date(),
    sleep = defaultSleep,
    log = console.log,
    limit,
    only,
    sitePauseMs = DEFAULT_SITE_PAUSE_MS,
    retryPauseMs = DEFAULT_RETRY_PAUSE_MS,
    transformText,
  } = deps;

  let sites = await repo.listActiveSites();
  if (only) {
    const needle = only.toLowerCase();
    sites = sites.filter((s) => s.name.toLowerCase().includes(needle));
  }
  if (limit !== undefined) {
    sites = sites.slice(0, Math.max(0, limit));
  }

  const siteMap = new Map<string, SiteRow>();
  for (const s of sites) {
    siteMap.set(s.id, s);
  }

  const summary: RunCheckSummary = {
    sitesChecked: sites.length,
    baseline: 0,
    unchanged: 0,
    changed: 0,
    removalsOnly: 0,
    errors: 0,
    skippedRateLimit: 0,
    postingsInserted: 0,
    notificationsSent: 0,
    retriedNotifications: 0,
    rateLimited: false,
  };

  let rateLimited = false;

  for (let i = 0; i < sites.length; i++) {
    if (i > 0) {
      await sleep(sitePauseMs);
    }

    const site = sites[i];
    const startedAt = new Date().toISOString();

    let page: FetchPageResult;
    try {
      page = await fetchPage(site.url);
    } catch (err: unknown) {
      if (err instanceof FetchError) {
        log(`[${site.name}] fetch error (${err.code}): ${err.message}`);
        await repo.logRun({
          site_id: site.id,
          started_at: startedAt,
          status: 'FETCH_ERROR',
          error_code: err.code,
          message: err.message,
        });
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        log(`[${site.name}] fetch error (FETCH_UNKNOWN): ${msg}`);
        await repo.logRun({
          site_id: site.id,
          started_at: startedAt,
          status: 'FETCH_ERROR',
          error_code: 'FETCH_UNKNOWN',
          message: msg,
        });
      }
      summary.errors += 1;
      continue;
    }

    let text = cleanText(page.html);
    if (transformText) {
      text = transformText(site.name, text);
    }
    const hash = hashText(text);
    const prevSnapshot = await repo.getSnapshot(site.id);

    if (!prevSnapshot) {
      await repo.upsertSnapshot(site.id, hash, text);
      log(`[${site.name}] baseline`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'BASELINE',
      });
      summary.baseline += 1;
      continue;
    }

    if (hash === prevSnapshot.hash) {
      log(`[${site.name}] unchanged`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'UNCHANGED',
      });
      summary.unchanged += 1;
      continue;
    }

    const { added } = diffAdded(prevSnapshot.text, text);
    if (added.length === 0) {
      await repo.upsertSnapshot(site.id, hash, text);
      log(`[${site.name}] removals only; snapshot saved`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'REMOVALS_ONLY',
      });
      summary.removalsOnly += 1;
      continue;
    }

    if (rateLimited) {
      log(`[${site.name}] skipped classification due to rate limit; snapshot not saved`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'SKIPPED_RATE_LIMITED',
        error_code: 'MODEL_RATE_LIMITED',
        message: 'Skipped due to earlier rate limit in this run',
      });
      summary.skippedRateLimit += 1;
      continue;
    }

    let result: ClassifyResult;
    try {
      result = await classifyWithRetry(
        classify,
        added.join('\n'),
        sleep,
        retryPauseMs,
        log,
        site.name
      );
    } catch (err: unknown) {
      if (err instanceof ModelError) {
        if (err.code === 'MODEL_RATE_LIMITED') {
          rateLimited = true;
          summary.rateLimited = true;
        }
        log(`[${site.name}] model error (${err.code}): ${err.message}`);
        await repo.logRun({
          site_id: site.id,
          started_at: startedAt,
          status: err.code === 'MODEL_RATE_LIMITED' ? 'RATE_LIMITED' : 'MODEL_ERROR',
          error_code: err.code,
          message: err.message,
        });
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        log(`[${site.name}] model error (MODEL_UNKNOWN): ${msg}`);
        await repo.logRun({
          site_id: site.id,
          started_at: startedAt,
          status: 'MODEL_ERROR',
          error_code: 'MODEL_UNKNOWN',
          message: msg,
        });
      }
      summary.errors += 1;
      continue;
    }

    if (result.truncated) {
      log(`[${site.name}] classifier input truncated (>8000 chars)`);
    }

    for (const posting of result.postings) {
      if (!posting.isInternship) {
        continue;
      }

      const { inserted, posting: row } = await repo.insertPostingIfNew(site.id, {
        title: posting.title ?? 'Untitled internship',
        deadline_text: posting.deadlineText,
        apply_url: posting.applyUrl,
      });

      if (inserted) {
        summary.postingsInserted += 1;
      }

      if (inserted && shouldAlert(posting, today)) {
        try {
          await notifier.send({
            siteName: site.name,
            title: row.title,
            deadlineText: row.deadline_text,
            applyUrl: row.apply_url,
            pageUrl: site.url,
          });
          await repo.markNotified(row.id);
          summary.notificationsSent += 1;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          log(`[${site.name}] notifier failed for "${row.title}": ${msg}`);
        }
      }
    }

    await repo.upsertSnapshot(site.id, hash, text);
    log(`[${site.name}] changed (${result.postings.length} classified)`);
    await repo.logRun({
      site_id: site.id,
      started_at: startedAt,
      status: 'CHANGED',
      message: result.truncated ? 'Classified (input truncated)' : null,
    });
    summary.changed += 1;
  }

  // Retry any unnotified postings that still satisfy shouldAlert
  const unnotified = await repo.listUnnotifiedPostings();
  for (const row of unnotified) {
    if (!shouldAlert({ isInternship: true, deadlineText: row.deadline_text }, today)) {
      continue;
    }

    let site = siteMap.get(row.site_id);
    if (!site) {
      site = (await repo.getSite(row.site_id)) ?? undefined;
      if (site) {
        siteMap.set(site.id, site);
      }
    }

    const siteName = site?.name ?? 'Unknown site';
    const pageUrl = site?.url ?? row.apply_url ?? '';

    try {
      await notifier.send({
        siteName,
        title: row.title,
        deadlineText: row.deadline_text,
        applyUrl: row.apply_url,
        pageUrl,
      });
      await repo.markNotified(row.id);
      summary.notificationsSent += 1;
      summary.retriedNotifications += 1;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`[${siteName}] retry notifier failed for "${row.title}": ${msg}`);
    }
  }

  return summary;
}

export function exitCodeFor(summary: RunCheckSummary): number {
  // A total outage (every checked site failed) shows red in GitHub.
  if (summary.sitesChecked > 0 && summary.errors === summary.sitesChecked) {
    return 2;
  }
  return 0;
}

