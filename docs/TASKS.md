T001 Scaffold: Next.js TS strict, Tailwind, vitest, eslint, env example, README stub. Check: npm run build, npm test pass.
T002 fetchPage + cleanText: polite fetch, timeout, robots check, strip to text. Check: unit tests with HTML fixtures.
T003 diffAdded + hash: returns hash and added lines only. Check: tests for no-change, added, removed, reordered.
T004 classifyPosting: Gemini JSON call + zod schema + retry on invalid output. Check: tests with mocked model responses, malformed output rejected.
T005 Supabase schema (sites, snapshots, postings, run_log) + data layer. Check: migration applies, insert/dedupe tests.
T006 runCheck script: loop sites, baseline rule, per-site error isolation. Check: dry run against 2 real sites.
T007 Telegram notifier. Check: test message arrives; failure doesn't crash the run.
T008 GitHub Actions cron + secrets. Check: manual dispatch run succeeds.
T009 Dashboard + add-site form (admin password). Check: page renders live data.
T010 Evaluation script on labeled snapshots; put precision/recall in README. Check: script prints metrics