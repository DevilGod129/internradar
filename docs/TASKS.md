T001 [x] Scaffold: Next.js TS strict, Tailwind, vitest, eslint, env example. Check: build, test pass.
T002 [x] fetchPage + cleanText (re-verify redirect/robots/error-code tests).
T003 [x] hashText + diffAdded.
T004 [x] deadline parser, shouldAlert, Gemini classifier (mocked tests + 1 live smoke test).
T005 [x] Supabase schema + Repository (in-memory + Supabase). Check: unit tests pass, migration ready, db-smoke script created.
T006 [x] runCheck: loop active sites, baseline rule, snapshot saved only after successful classification, per-site error isolation, stop on rate limit.
T007 [x] Discord webhook notifier. Check: test message arrives; failure leaves notified_at null so it retries.
T008 [ ] GitHub Actions cron + secrets. Check: manual run succeeds.
T009 [x] Dashboard (read-only) + add-site form behind ADMIN_PASSWORD.
T010 [x] Evaluation script over eval/labels.json: precision, recall, title/deadline accuracy; results in README.
T011 [x] Baseline classification via internFilter + shared classifyAndStore; runBackfill + scripts/backfill.ts; model budget; classifier timeoutMs 30000.
T012 [x] Classifier chain: second Gemini model, GitHub Models, Groq, OpenRouter, opt-in rules step; deadline text normalizer.
