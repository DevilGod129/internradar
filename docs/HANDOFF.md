# HANDOFF — internradar

## Status
T001–T007 done. Next: T008 (GitHub Actions cron + secrets).

## Done
- T001 scaffold: Next.js 16, TS strict, Tailwind, vitest, .env.example, .gitignore, .clineignore.
- T002 lib/fetchPage.ts, lib/cleanText.ts, lib/errors.ts (polite fetch, robots, size cap, text cleaning).
- T003 lib/diff.ts: hashText, diffAdded (baseline on first run).
- T004 lib/deadline.ts (isExpired, shouldAlert), lib/classify.ts (Gemini REST + zod, retry once on bad JSON, typed ModelError). Default timeoutMs is 30000.
- T005 supabase/migrations/001_init.sql, lib/db.ts, lib/db.supabase.ts, scripts/db-smoke.ts, tests/db.test.ts.
- T006 lib/notify.ts, lib/runCheck.ts, scripts/run-check.ts, scripts/seed-sites.ts, data/sites.json, tests/runCheck.test.ts.
- T007 lib/discord.ts (DiscordNotifier), lib/errors.ts (NotifyError + NETWORK_ERROR), lib/fetchPage.ts (NETWORK_ERROR wrapping), scripts/run-check.ts (DiscordNotifier selection), scripts/test-discord.ts, tests/discord.test.ts, tests/fetchPage.test.ts.
- T011 lib/internFilter.ts (hasInternSignal, internContext) used by lib/runCheck.ts via shared classifyAndStore; baseline path classifies and saves snapshot only on success; changed page with no intern signal saves snapshot and logs NO_INTERN_SIGNAL; model budget (maxModelCalls) with SKIPPED_BUDGET; per-site notification cap of 5 for baseline/backfill with one summary notification; lib/runCheck.ts exports runBackfill; scripts/backfill.ts (--dry-run, --only, --limit, --quiet, --max-calls) using DryRunRepository + ConsoleNotifier; scripts/run-check.ts reads MAX_MODEL_CALLS env and --max-calls.
- eval/: labels.json + examples (26 examples; 8 synthetic positives, real negatives).
- Live smoke test: classifier works against the real API (scripts/try-classify.ts).

## Known issues
- Gemini returns 503/timeouts at busy times; classify does not retry those.
- npm audit: dev-tooling findings (vitest/tinypool) and cheerio's css-what; not fixing with --force.
- fetchPage: verify redirect handling and robots 5xx behaviour (see tests).

## Rules to keep in T011
- First run per site = baseline: classify via internContext(text). No intern signal -> no model call, save snapshot, log BASELINE (0 postings). Classification success -> save snapshot, insert isInternship postings, notify (capped at 5 per site + one summary notification), then save. Classification failure -> leave snapshot unsaved so next run retries.
- Save a snapshot ONLY after classification succeeded for that site (baseline, changed, backfill never change snapshot on failure).
- Classify only when the hash changed and there are added lines (changed path). No intern signal -> save snapshot, log NO_INTERN_SIGNAL, no model call.
- On MODEL_RATE_LIMITED stop all model calls for the run; on other errors log and continue with the next site. When model budget is exhausted, skip classification, leave snapshot unsaved, log SKIPPED_BUDGET, and keep processing sites that need no model call.
- Insert posting, then Discord webhook, then markNotified; unsent alerts are retried next run. Capped postings get one summary notification and are marked notified.
- runBackfill reads stored snapshots only: never fetches, never changes snapshots, logs BACKFILL. --dry-run wraps repository in DryRunRepository (reads delegate, writes no-op) and uses ConsoleNotifier.

## Commands
npm test; npx tsc --noEmit; npm run lint; npm run build
npx tsx --env-file=.env.local scripts/try-classify.ts
npx tsx --env-file=.env.local scripts/db-smoke.ts
npx tsx scripts/backfill.ts --dry-run --only <name>

## Env
GEMINI_API_KEY (separate from Cline's), GEMINI_MODEL (a model tested in AI Studio), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server-only), DISCORD_WEBHOOK_URL, ADMIN_PASSWORD, MAX_MODEL_CALLS

## Next step
T008 per docs/TASKS.md.