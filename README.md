# InternRadar
Ps: Independent student project. Not affiliated with the listed companies. Data comes from their public pages.

InternRadar watches Nepali company career pages and sends a Discord alert when a new internship appears. It fetches each page politely, detects what changed, asks an AI model to pick out real internship openings from the new text, and shows everything on a public dashboard.

**Live dashboard:** https://internradar-mu.vercel.app  
**Admin form (password protected):** https://internradar-mu.vercel.app/admin

![InternRadar dashboard](docs/images/dashboard.png)

## What it does

- Checks every watched career page every six hours using GitHub Actions.
- Skips pages that did not change, and pages whose new text never mentions internships. No model call is spent on them.
- Uses a language model only to read the relevant text and return structured data: title, deadline text, apply link.
- Tracks deadlines, stores closed internships without alerting, and never alerts on the same posting twice.
- Sends Discord alerts. A failed alert is retried on the next run.
- Keeps working when one model is exhausted: it switches to a second Gemini model, then other free providers.

## Architecture

```text
GitHub Actions (every 6 hours)
        |
   scripts/run-check.ts
        |
  fetch page --> clean text --> hash --> compare with saved snapshot
        |                                     |
   (robots.txt, size, redirect,         changed? take only the added lines
    URL-safety checks)                        |
                                  keyword filter: any internship wording?
                                              |
                                  classifier chain (JSON, validated with Zod)
                       Gemini -> Gemini fallback -> GitHub Models -> Groq -> OpenRouter -> rules (opt-in)
                                              |
                          new open posting? --> Supabase  --> Discord alert
                                              |
                                   Vercel dashboard reads Supabase
```

Every site is processed on its own. A fetch, database or model failure on one site never stops the rest of the run. A snapshot is saved only after classification succeeded, so a failed check is retried on the next run instead of silently losing a posting.

## Tech stack

Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres), Google Gemini plus optional Groq, GitHub Models and OpenRouter, Discord webhooks, Cheerio, Zod, Vitest, GitHub Actions, Vercel.

## How a check works

1. Load active sites from Supabase.
2. Fetch the page: HTTP(S) only, `robots.txt` honored on every redirect hop (max 5), 15 s timeout, 2 MB cap, public hosts only, identifiable user agent (`InternRadarBot`).
3. Convert HTML to clean text, one line per block, and hash it.
4. First check of a site: run the keyword filter on the whole page. If it mentions internships, classify it. Save the snapshot only if that succeeded. At most 5 alerts per site, then one summary message.
5. Later checks: if the hash is unchanged, stop. Otherwise take only the added lines.
6. If the added text has no internship wording, save the snapshot and stop.
7. Otherwise send the surrounding context (capped at about 6,000 characters) to the classifier chain. The text is wrapped as untrusted data, and the model's answer must pass a Zod schema.
8. For each internship found: skip if already stored, store it, and alert if its deadline has not passed. Deadlines the app cannot parse (for example Bikram Sambat dates) are treated as open.
9. Failed classification leaves the snapshot unsaved. A per-run model-call budget (default 5) stops quota exhaustion from burning the whole free tier.

## Classifier chain

| Step                             | Used when                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------- |
| Gemini (`GEMINI_MODEL`)          | always first                                                                    |
| Gemini (`GEMINI_FALLBACK_MODEL`) | the first fails with a timeout, a rate limit, a server error, or invalid output |
| GitHub Models                    | configured with `GH_MODELS_TOKEN` and `GH_MODELS_MODEL`                         |
| Groq                             | configured with `GROQ_API_KEY` and `GROQ_MODEL`                                 |
| OpenRouter                       | configured with `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`                     |
| Rules only (no model)            | opt-in with `ENABLE_RULES_FALLBACK=1`                                           |

A provider with a missing key or model is skipped. The rules step is a last resort: it needs internship wording plus an "apply" or date cue, marks titles "(unverified)", and can produce false alerts, which is why it is off by default.

## Evaluation

26 labeled examples in `eval/`: 12 real page excerpts and 14 synthetic cases that cover open and closed internships, marketing text, full-time roles, Nepali script and "international/internal" traps. `scripts/eval.ts` runs the real pipeline (keyword filter, then classifier).

Model `gemini-3.5-flash-lite`, 15 Dec 2026, deadlines judged as of 9 Dec 2026:

| Group      | Examples | Alert precision           | Alert recall | Internship precision | Internship recall |
| ---------- | -------- | ------------------------- | ------------ | -------------------- | ----------------- |
| All        | 26       | 100%                      | 100%         | 100%                 | 100%              |
| Real pages | 12       | n/a (no open internships) | n/a          | 100%                 | 100%              |
| Synthetic  | 14       | 100%                      | 100%         | 100%                 | 100%              |

- Keyword filter skipped 11 examples without a model call. None of them was an internship.
- On the 8 open internships: title 100% exact, deadline text 100% exact, apply link 3 of 3.
- Details: [docs/EVAL-RESULTS.md](docs/EVAL-RESULTS.md). An earlier run with `gemini-3.6-flash` timed out on 5 of 12 examples ([partial results](docs/EVAL-RESULTS-3.6-flash-partial.md)), which is why the default is Flash-Lite.

How to read these numbers: the set is small and labeled by the author. The 8 open internships are synthetic, and the real pages had none open at test time, so real-world precision and recall are not proven. The two real closed internships were identified correctly.

## Built with AI coding agents

I built this with AI coding agents under a fixed process: write a spec and task list, have the agent plan before it edits, approve each plan, run the agent, then check the result myself.

- `AGENTS.md` sets rules for agents: one task at a time, no new dependencies without approval, never read secrets, never claim a check passed unless it ran. Tasks T001 to T011 are in `docs/TASKS.md`.
- Tools: Cline in VS Code with free Gemini models for most of the implementation. Claude in a chat session for planning, code review, and some modules (the evaluation script, keyword filter, provider chain and dashboard pages), which I tested and reviewed.
- Reviews that caught real problems:
  - An agent reported a task complete while a test file was corrupted and checks were red. I re-ran every check myself.
  - The first fetcher followed redirects without re-checking `robots.txt` on each hop.
  - A new site's first check never classified the page, so an internship already on it was missed. I found it by adding my own test site, and fixed it with the baseline classification and a backfill script.
  - The dashboard crashed under Next 16 Cache Components until the data read moved behind `connection()` and `Suspense`.
  - A hard-coded default model name had to be removed.
- Free-tier limits shaped the design: keyword prefilter, per-run call budget, fallback chain, retry-without-saving.

## Setup

Requirements: Node.js 22, npm, a Supabase project, a Gemini API key, a Discord webhook.

```bash
npm ci
copy .env.example .env.local
```

Run `supabase/migrations/001_init.sql` and then `002_grants.sql` in the Supabase SQL editor. Row Level Security is on with no public policies; only server code with the service-role key can read or write.

| Variable                                 | Purpose                                                           |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `GEMINI_API_KEY`                         | Gemini key. Use a different key from the one in your coding agent |
| `GEMINI_MODEL`                           | Primary model id                                                  |
| `GEMINI_FALLBACK_MODEL`                  | Optional second Gemini model                                      |
| `GROQ_API_KEY`, `GROQ_MODEL`             | Optional Groq fallback                                            |
| `GH_MODELS_TOKEN`, `GH_MODELS_MODEL`     | Optional GitHub Models fallback                                   |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Optional OpenRouter fallback                                      |
| `ENABLE_RULES_FALLBACK`                  | Set to `1` to allow the unverified rules step                     |
| `SUPABASE_URL`                           | Project URL                                                       |
| `SUPABASE_SERVICE_ROLE_KEY`              | Server-only. Never expose it to the browser                       |
| `DISCORD_WEBHOOK_URL`                    | Alert channel                                                     |
| `ADMIN_PASSWORD`                         | Admin form password. Use 20 or more random characters             |
| `MAX_MODEL_CALLS`                        | Optional per-run model-call budget                                |

Add career pages in `data/sites.json` and run `npx tsx scripts/seed-sites.ts`, or use the admin form. Then:

```bash
npm run dev
npx tsx --env-file=.env.local scripts/run-check.ts --dry-run --limit 2
```

## Deployment

- **Dashboard (Vercel):** import the repo and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `ADMIN_PASSWORD`. Nothing else is needed.
- **Scheduled checks (GitHub Actions):** `.github/workflows/check.yml` runs at 17 minutes past every sixth hour and on manual start. Repository secrets: `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DISCORD_WEBHOOK_URL`, and optionally `GROQ_API_KEY`. Repository variables: `GEMINI_MODEL`, and optionally `GEMINI_FALLBACK_MODEL`, `GROQ_MODEL`, `GH_MODELS_MODEL`, `ENABLE_RULES_FALLBACK`. The workflow requests `models: read` so GitHub Models works with the built-in token. More in [docs/DEPLOY.md](docs/DEPLOY.md).

## Commands

```bash
npm test                  # unit tests
npx tsc --noEmit          # type check
npm run lint
npm run build

npx tsx --env-file=.env.local scripts/run-check.ts [--dry-run] [--only name] [--limit n] [--max-calls n]
npx tsx --env-file=.env.local scripts/backfill.ts [--dry-run] [--only name] [--quiet]
npx tsx --env-file=.env.local scripts/eval.ts [--only real|synthetic] [--delay ms]
npx tsx --env-file=.env.local scripts/try-providers.ts     # test each configured model provider
npx tsx scripts/inspect-site.ts <url>                      # what the checker sees on a page
powershell -File scripts/check-secrets.ps1                 # confirm no secret is in Git history
```

`run-check --dry-run` uses an in-memory copy of the database saved to `.dry-run-state.json`. `--inject <file>` (dry-run only) appends text to a page to demonstrate an alert end to end.

## Security

- Secrets live only in `.env.local`, GitHub secrets and Vercel settings. `scripts/check-secrets.ps1` scans history for them.
- The admin check is timing-safe and rate-slowed. Added URLs must be public: private, loopback, link-local, single-label and credential-bearing hosts are rejected, also on every redirect hop.
- Page text is treated as untrusted. It is delimited, model output is schema-validated, and application links must be HTTP(S).
- Discord messages disable mentions, so page text can never ping a role.

## Limitations

- Static HTML pages only. Pages that load jobs with JavaScript, need a login, or are announced only on Facebook or LinkedIn are not covered.
- Some sites reset or block connections from certain networks. The bot identifies itself honestly and does not imitate a browser, so those sites are paused.
- Postings without a stated deadline never expire on the dashboard.
- Bikram Sambat and other unparseable deadlines are treated as open.
- Evaluation set is small, with synthetic positives (see above).
- A public hostname that points at a private address is not blocked.
- One admin password and one shared Discord channel.
- Free model tiers have daily limits. The keyword filter, call budget and fallback chain reduce the risk but cannot remove it.

## Future work

Mark postings as removed when they leave the page; weekly Discord digest and deadline reminders; Lever, Greenhouse and Workable adapters for exact deadlines without a model; Bikram Sambat conversion; auto-pause for failing sites; parallel fetching for large site lists; field tags and filters; RSS feed; a "wrong result" button that feeds the evaluation set.
