# HANDOFF — internradar

## Status
T001–T007 done. Next: T008 (GitHub Actions cron + secrets).

## Done
- T001 scaffold: Next.js 16, TS strict, Tailwind, vitest, .env.example, .gitignore, .clineignore.
- T002 lib/fetchPage.ts, lib/cleanText.ts, lib/errors.ts (polite fetch, robots, size cap, text cleaning).
- T003 lib/diff.ts: hashText, diffAdded (baseline on first run).
- T004 lib/deadline.ts (isExpired, shouldAlert), lib/classify.ts (Gemini REST + zod, retry once on bad JSON, typed ModelError).
- T005 supabase/migrations/001_init.sql, lib/db.ts, lib/db.supabase.ts, scripts/db-smoke.ts, tests/db.test.ts.
- T006 lib/notify.ts, lib/runCheck.ts, scripts/run-check.ts, scripts/seed-sites.ts, data/sites.json, tests/runCheck.test.ts.
- T007 lib/discord.ts (DiscordNotifier), lib/errors.ts (NotifyError + NETWORK_ERROR), lib/fetchPage.ts (NETWORK_ERROR wrapping), scripts/run-check.ts (DiscordNotifier selection), scripts/test-discord.ts, tests/discord.test.ts, tests/fetchPage.test.ts.
- eval/: labels.json + examples (26 examples; 8 synthetic positives, real negatives).
- Live smoke test: classifier works against the real API (scripts/try-classify.ts).

## Known issues
- Gemini returns 503/timeouts at busy times; classify does not retry those.
- npm audit: dev-tooling findings (vitest/tinypool) and cheerio's css-what; not fixing with --force.
- fetchPage: verify redirect handling and robots 5xx behaviour (see tests).

## Rules to keep in T006
- Save a snapshot ONLY after classification succeeded for that site.
- Classify only when the hash changed and there are added lines.
- First run per site = baseline, no alerts.
- On MODEL_RATE_LIMITED stop all model calls for the run; on other errors log and continue with the next site.
- Insert posting, then Discord webhook, then markNotified; unsent alerts are retried next run.

## Commands
npm test; npx tsc --noEmit; npm run lint
npx tsx --env-file=.env.local scripts/try-classify.ts
npx tsx --env-file=.env.local scripts/db-smoke.ts

## Env
GEMINI_API_KEY (separate from Cline's), GEMINI_MODEL (a model tested in AI Studio), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server-only), DISCORD_WEBHOOK_URL, ADMIN_PASSWORD

## Next step
T008 per docs/TASKS.md.