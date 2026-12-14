import { ClassifyResult } from './classify';
import { cleanText } from './cleanText';
import { PostingRow, Repository, SiteRow } from './db';
import { shouldAlert } from './deadline';
import { diffAdded, hashText } from './diff';
import { FetchError, ModelError } from './errors';
import { FetchPageResult } from './fetchPage';
import { internContext } from './internFilter';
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
  maxModelCalls?: number;
}

export interface RunCheckSummary {
  sitesChecked: number;
  baseline: number;
  unchanged: number;
  changed: number;
  removalsOnly: number;
  noInternSignal: number;
  errors: number;
  skippedRateLimit: number;
  skippedBudget: number;
  postingsInserted: number;
  notificationsSent: number;
  retriedNotifications: number;
  rateLimited: boolean;
  modelCalls: number;
}

export interface RunBackfillDeps {
  repo: Repository;
  classify: (addedText: string) => Promise<ClassifyResult>;
  notifier: Notifier;
  today?: Date | string;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
  limit?: number;
  only?: string;
  sitePauseMs?: number;
  retryPauseMs?: number;
  quiet?: boolean;
  maxModelCalls?: number;
}

export interface RunBackfillSummary {
  sitesChecked: number;
  sitesWithSnapshot: number;
  noInternSignal: number;
  classified: number;
  errors: number;
  skippedRateLimit: number;
  skippedBudget: number;
  postingsInserted: number;
  notificationsSent: number;
  rateLimited: boolean;
  modelCalls: number;
}

const DEFAULT_SITE_PAUSE_MS = 1500;
const DEFAULT_RETRY_PAUSE_MS = 2000;
const DEFAULT_MAX_MODEL_CALLS = 5;
const DEFAULT_BACKFILL_MAX_MODEL_CALLS = 8;
const MAX_NOTIFICATIONS_PER_SITE = 5;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableModelError(err: unknown): err is ModelError {
  if (!(err instanceof ModelError)) return false;
  if (err.code === 'MODEL_TIMEOUT') return true;
  if (err.code === 'MODEL_HTTP_ERROR' && (err.status ?? 0) >= 500) return true;
  return false;
}

export type ClassifySource = 'baseline' | 'changed' | 'backfill';

export interface ClassifyAndStoreResult {
  ok: boolean;
  status:
    | 'NO_INTERN_SIGNAL'
    | 'CLASSIFIED'
    | 'SKIPPED_RATE_LIMITED'
    | 'SKIPPED_BUDGET'
    | 'MODEL_ERROR'
    | 'RATE_LIMITED';
  postingsFound: number;
  postingsInserted: number;
  truncated?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface ClassifyAndStoreContext {
  repo: Repository;
  classify: (addedText: string) => Promise<ClassifyResult>;
  notifier: Notifier;
  today: Date | string;
  sleep: (ms: number) => Promise<void>;
  log: (msg: string) => void;
  retryPauseMs: number;
  maxModelCalls: number;
  getModelCalls: () => number;
  incrementModelCalls: () => number;
  isRateLimited: () => boolean;
  setRateLimited: () => void;
  recordPostingsInserted: (count: number) => void;
  recordNotificationsSent: (count: number) => void;
  recordError: () => void;
  recordSkippedRateLimit: () => void;
  recordSkippedBudget: () => void;
  startedAt: string;
  quiet?: boolean;
}

async function executeClassifyWithRetry(
  contextText: string,
  site: SiteRow,
  ctx: ClassifyAndStoreContext
): Promise<
  | { success: true; result: ClassifyResult }
  | { success: false; status: 'RATE_LIMITED' | 'MODEL_ERROR'; code: string; message: string }
> {
  let result: ClassifyResult;
  try {
    ctx.incrementModelCalls();
    try {
      result = await ctx.classify(contextText);
    } catch (firstErr: unknown) {
      if (isRetryableModelError(firstErr) && ctx.getModelCalls() < ctx.maxModelCalls) {
        ctx.log(
          `[${site.name}] transient model error (${firstErr.code}); retrying once after ${ctx.retryPauseMs}ms`
        );
        await ctx.sleep(ctx.retryPauseMs);
        ctx.incrementModelCalls();
        result = await ctx.classify(contextText);
      } else {
        throw firstErr;
      }
    }
    return { success: true, result };
  } catch (err: unknown) {
    if (err instanceof ModelError) {
      if (err.code === 'MODEL_RATE_LIMITED') {
        ctx.setRateLimited();
      }
      ctx.log(`[${site.name}] model error (${err.code}): ${err.message}`);
      await ctx.repo.logRun({
        site_id: site.id,
        started_at: ctx.startedAt,
        status: err.code === 'MODEL_RATE_LIMITED' ? 'RATE_LIMITED' : 'MODEL_ERROR',
        error_code: err.code,
        message: err.message,
      });
      ctx.recordError();
      return {
        success: false,
        status: err.code === 'MODEL_RATE_LIMITED' ? 'RATE_LIMITED' : 'MODEL_ERROR',
        code: err.code,
        message: err.message,
      };
    }

    const msg = err instanceof Error ? err.message : String(err);
    ctx.log(`[${site.name}] model error (MODEL_UNKNOWN): ${msg}`);
    await ctx.repo.logRun({
      site_id: site.id,
      started_at: ctx.startedAt,
      status: 'MODEL_ERROR',
      error_code: 'MODEL_UNKNOWN',
      message: msg,
    });
    ctx.recordError();
    return {
      success: false,
      status: 'MODEL_ERROR',
      code: 'MODEL_UNKNOWN',
      message: msg,
    };
  }
}

async function processPostingsAndNotify(
  site: SiteRow,
  postings: ClassifyResult['postings'],
  source: ClassifySource,
  ctx: ClassifyAndStoreContext
): Promise<{ postingsFound: number; postingsInserted: number }> {
  let postingsFound = 0;
  let postingsInserted = 0;
  let notificationsSentForSite = 0;
  const cappedPostings: PostingRow[] = [];

  for (const posting of postings) {
    if (!posting.isInternship) {
      continue;
    }
    postingsFound += 1;

    const { inserted, posting: row } = await ctx.repo.insertPostingIfNew(site.id, {
      title: posting.title ?? 'Untitled internship',
      deadline_text: posting.deadlineText,
      apply_url: posting.applyUrl,
    });

    if (inserted) {
      postingsInserted += 1;
      ctx.recordPostingsInserted(1);
    }

    if (ctx.quiet) {
      if (inserted) {
        await ctx.repo.markNotified(row.id);
      }
      continue;
    }

    if (inserted && shouldAlert(posting, ctx.today)) {
      if (source === 'baseline' || source === 'backfill') {
        if (notificationsSentForSite < MAX_NOTIFICATIONS_PER_SITE) {
          try {
            await ctx.notifier.send({
              siteName: site.name,
              title: row.title,
              deadlineText: row.deadline_text,
              applyUrl: row.apply_url,
              pageUrl: site.url,
            });
            await ctx.repo.markNotified(row.id);
            ctx.recordNotificationsSent(1);
            notificationsSentForSite += 1;
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            ctx.log(`[${site.name}] notifier failed for "${row.title}": ${msg}`);
          }
        } else {
          cappedPostings.push(row);
        }
      } else {
        try {
          await ctx.notifier.send({
            siteName: site.name,
            title: row.title,
            deadlineText: row.deadline_text,
            applyUrl: row.apply_url,
            pageUrl: site.url,
          });
          await ctx.repo.markNotified(row.id);
          ctx.recordNotificationsSent(1);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          ctx.log(`[${site.name}] notifier failed for "${row.title}": ${msg}`);
        }
      }
    }
  }

  if (cappedPostings.length > 0) {
    ctx.log(`[${site.name}] capped notifications: ${cappedPostings.length} more postings found`);
    try {
      await ctx.notifier.send({
        siteName: site.name,
        title: `${cappedPostings.length} more internships found`,
        deadlineText: null,
        applyUrl: null,
        pageUrl: site.url,
      });
      ctx.recordNotificationsSent(1);
      for (const row of cappedPostings) {
        await ctx.repo.markNotified(row.id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      ctx.log(`[${site.name}] summary notifier failed: ${msg}`);
    }
  }

  return { postingsFound, postingsInserted };
}

export async function classifyAndStore(
  site: SiteRow,
  text: string,
  source: ClassifySource,
  ctx: ClassifyAndStoreContext
): Promise<ClassifyAndStoreResult> {
  const context = internContext(text);
  if (context.hits === 0) {
    return {
      ok: true,
      status: 'NO_INTERN_SIGNAL',
      postingsFound: 0,
      postingsInserted: 0,
    };
  }

  if (ctx.isRateLimited()) {
    ctx.log(`[${site.name}] skipped classification due to rate limit; snapshot not saved`);
    await ctx.repo.logRun({
      site_id: site.id,
      started_at: ctx.startedAt,
      status: 'SKIPPED_RATE_LIMITED',
      error_code: 'MODEL_RATE_LIMITED',
      message: 'Skipped due to earlier rate limit in this run',
    });
    ctx.recordSkippedRateLimit();
    return {
      ok: false,
      status: 'SKIPPED_RATE_LIMITED',
      postingsFound: 0,
      postingsInserted: 0,
    };
  }

  if (ctx.getModelCalls() >= ctx.maxModelCalls) {
    ctx.log(
      `[${site.name}] skipped classification: model budget reached (${ctx.getModelCalls()}/${ctx.maxModelCalls}); snapshot not saved`
    );
    await ctx.repo.logRun({
      site_id: site.id,
      started_at: ctx.startedAt,
      status: 'SKIPPED_BUDGET',
      message: `Skipped: model call budget reached (${ctx.getModelCalls()}/${ctx.maxModelCalls})`,
    });
    ctx.recordSkippedBudget();
    return {
      ok: false,
      status: 'SKIPPED_BUDGET',
      postingsFound: 0,
      postingsInserted: 0,
    };
  }

  const modelOutcome = await executeClassifyWithRetry(context.text, site, ctx);
  if (!modelOutcome.success) {
    return {
      ok: false,
      status: modelOutcome.status,
      postingsFound: 0,
      postingsInserted: 0,
      errorCode: modelOutcome.code,
      errorMessage: modelOutcome.message,
    };
  }

  const result = modelOutcome.result;
  if (result.truncated || context.truncated) {
    ctx.log(`[${site.name}] classifier input truncated (>8000 chars)`);
  }

  const { postingsFound, postingsInserted } = await processPostingsAndNotify(
    site,
    result.postings,
    source,
    ctx
  );

  return {
    ok: true,
    status: 'CLASSIFIED',
    postingsFound,
    postingsInserted,
    truncated: result.truncated || context.truncated,
  };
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
    maxModelCalls = DEFAULT_MAX_MODEL_CALLS,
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

  let rateLimited = false;
  let modelCalls = 0;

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

    const ctx: ClassifyAndStoreContext = {
      repo,
      classify,
      notifier,
      today,
      sleep,
      log,
      retryPauseMs,
      maxModelCalls,
      getModelCalls: () => modelCalls,
      incrementModelCalls: () => {
        modelCalls += 1;
        summary.modelCalls = modelCalls;
        return modelCalls;
      },
      isRateLimited: () => rateLimited,
      setRateLimited: () => {
        rateLimited = true;
        summary.rateLimited = true;
      },
      recordPostingsInserted: (count: number) => {
        summary.postingsInserted += count;
      },
      recordNotificationsSent: (count: number) => {
        summary.notificationsSent += count;
      },
      recordError: () => {
        summary.errors += 1;
      },
      recordSkippedRateLimit: () => {
        summary.skippedRateLimit += 1;
      },
      recordSkippedBudget: () => {
        summary.skippedBudget += 1;
      },
      startedAt,
    };

    if (!prevSnapshot) {
      const outcome = await classifyAndStore(site, text, 'baseline', ctx);
      if (!outcome.ok) {
        continue;
      }
      await repo.upsertSnapshot(site.id, hash, text);
      const msg =
        outcome.status === 'NO_INTERN_SIGNAL'
          ? '0 postings (no intern signal)'
          : `${outcome.postingsFound} postings (${outcome.postingsInserted} inserted)`;
      log(`[${site.name}] baseline (${msg})`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'BASELINE',
        message: msg,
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

    const outcome = await classifyAndStore(site, added.join('\n'), 'changed', ctx);
    if (!outcome.ok) {
      continue;
    }

    await repo.upsertSnapshot(site.id, hash, text);
    if (outcome.status === 'NO_INTERN_SIGNAL') {
      log(`[${site.name}] no intern signal; snapshot saved`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'NO_INTERN_SIGNAL',
      });
      summary.noInternSignal += 1;
      continue;
    }

    log(`[${site.name}] changed (${outcome.postingsFound} classified)`);
    await repo.logRun({
      site_id: site.id,
      started_at: startedAt,
      status: 'CHANGED',
      message: outcome.truncated ? 'Classified (input truncated)' : null,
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

export async function runBackfill(deps: RunBackfillDeps): Promise<RunBackfillSummary> {
  const {
    repo,
    classify,
    notifier,
    today = new Date(),
    sleep = defaultSleep,
    log = console.log,
    limit,
    only,
    sitePauseMs = DEFAULT_SITE_PAUSE_MS,
    retryPauseMs = DEFAULT_RETRY_PAUSE_MS,
    quiet = false,
    maxModelCalls = DEFAULT_BACKFILL_MAX_MODEL_CALLS,
  } = deps;

  let sites = await repo.listActiveSites();
  if (only) {
    const needle = only.toLowerCase();
    sites = sites.filter((s) => s.name.toLowerCase().includes(needle));
  }
  if (limit !== undefined) {
    sites = sites.slice(0, Math.max(0, limit));
  }

  const summary: RunBackfillSummary = {
    sitesChecked: sites.length,
    sitesWithSnapshot: 0,
    noInternSignal: 0,
    classified: 0,
    errors: 0,
    skippedRateLimit: 0,
    skippedBudget: 0,
    postingsInserted: 0,
    notificationsSent: 0,
    rateLimited: false,
    modelCalls: 0,
  };

  let modelCalls = 0;
  let rateLimited = false;
  let processedCount = 0;

  for (const site of sites) {
    const snapshot = await repo.getSnapshot(site.id);
    if (!snapshot) {
      log(`[${site.name}] backfill skipped (no snapshot)`);
      continue;
    }
    summary.sitesWithSnapshot += 1;

    if (processedCount > 0) {
      await sleep(sitePauseMs);
    }
    processedCount += 1;

    const startedAt = new Date().toISOString();
    const ctx: ClassifyAndStoreContext = {
      repo,
      classify,
      notifier,
      today,
      sleep,
      log,
      retryPauseMs,
      maxModelCalls,
      getModelCalls: () => modelCalls,
      incrementModelCalls: () => {
        modelCalls += 1;
        summary.modelCalls = modelCalls;
        return modelCalls;
      },
      isRateLimited: () => rateLimited,
      setRateLimited: () => {
        rateLimited = true;
        summary.rateLimited = true;
      },
      recordPostingsInserted: (count: number) => {
        summary.postingsInserted += count;
      },
      recordNotificationsSent: (count: number) => {
        summary.notificationsSent += count;
      },
      recordError: () => {
        summary.errors += 1;
      },
      recordSkippedRateLimit: () => {
        summary.skippedRateLimit += 1;
      },
      recordSkippedBudget: () => {
        summary.skippedBudget += 1;
      },
      startedAt,
      quiet,
    };

    const outcome = await classifyAndStore(site, snapshot.text, 'backfill', ctx);
    if (outcome.ok) {
      if (outcome.status === 'NO_INTERN_SIGNAL') {
        summary.noInternSignal += 1;
      } else {
        summary.classified += 1;
      }
      const msg =
        outcome.status === 'NO_INTERN_SIGNAL'
          ? '0 postings (no intern signal)'
          : `${outcome.postingsFound} postings (${outcome.postingsInserted} inserted)`;
      log(`[${site.name}] backfill completed (${msg})`);
      await repo.logRun({
        site_id: site.id,
        started_at: startedAt,
        status: 'BACKFILL',
        message: msg,
      });
    }
  }

  return summary;
}

