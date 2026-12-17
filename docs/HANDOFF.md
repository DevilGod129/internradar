# HANDOFF: internradar

## State

T001 to T012 done. Live: https://internradar-mu.vercel.app. Scheduled checks run in GitHub Actions every six hours.

## Pipeline

Fetch, clean text, hash, compare with the saved snapshot. A new site is classified on its first check. A changed page has only its added lines checked. A keyword filter decides whether any model call is needed. The classifier chain is Gemini, a second Gemini model, GitHub Models, Groq, OpenRouter, and an opt-in rules step. Results go to Supabase and Discord.

## Rules to keep

- Save a snapshot only after classification succeeded for that site.
- Never spend a model call on text without internship wording.
- Respect the per-run model-call budget.
- Alerts are capped at 5 per site per run, then one summary message.
- Never read `.env.local`. Never claim a check passed unless it ran.

## Commands

`npm test; npx tsc --noEmit; npm run lint; npm run build`
`npx tsx --env-file=.env.local scripts/run-check.ts --dry-run --limit 2`
`npx tsx --env-file=.env.local scripts/try-providers.ts`

## Known issues

- Static HTML pages only.
- Some sites reset or time out connections from certain networks.
- Postings without a deadline never expire.
- Bikram Sambat deadlines are treated as open.

## Next

README polish, fresh-clone test, CV update, submission. Then the items under "Future work" in the README.