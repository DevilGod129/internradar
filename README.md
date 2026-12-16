# InternRadar

InternRadar watches Nepali company career pages for newly added internship listings and sends alerts to Discord. It stores the latest page snapshot in Supabase, compares future checks for text changes, uses Google Gemini to identify specific internship or trainee roles, and exposes a read-only dashboard for open postings and watched pages.

The first successful check for a career page establishes a baseline and does not send notifications. Later checks report only newly detected listings.

## Live Deployment

The deployed dashboard is available at [https://internradar-mu.vercel.app](https://internradar-mu.vercel.app).

The public dashboard shows open postings, closed postings, watched career pages, and their latest check status. The admin form is available at [https://internradar-mu.vercel.app/admin](https://internradar-mu.vercel.app/admin).

## Features

- Scheduled checks every six hours through GitHub Actions
- Polite HTML fetching with `robots.txt` checks, redirects, timeouts, size limits, URL safety checks, and a 1.5-second pause between sites
- Normalized page text and SHA-256 snapshots
- Keyword prefiltering before model calls
- Gemini JSON classification validated with Zod
- Deadline-aware filtering, deduplication, and Discord notifications
- Automatic retries for unsent Discord alerts
- Supabase storage for sites, snapshots, postings, and per-site run logs
- Password-protected admin form for adding career pages
- Dashboard for open/closed postings and latest check status
- Dry-run and backfill utilities

## How It Works

1. The scheduler loads active sites from Supabase.
2. Each page is fetched, cleaned, normalized, and hashed.
3. A missing snapshot becomes the baseline. It is saved without creating alerts.
4. On an unchanged page, no model call is made.
5. On a changed page, only newly added text is checked for internship context.
6. Gemini extracts postings as structured JSON. Zod validates titles, deadlines, and HTTP(S) application URLs.
7. New postings are deduplicated by company, normalized title, and deadline.
8. Open postings are inserted and sent to Discord. Failed notifications remain unnotified and are retried on the next run.

Each site is processed independently: one fetch, database, or model failure does not stop the rest of the run.

## Screenshots

Screenshots can be added here once the dashboard is deployed.

## Tech Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS 4
- Supabase
- Google Gemini
- Discord webhooks
- Cheerio
- Zod
- Vitest
- GitHub Actions

## Project Structure

```text
app/                 Dashboard and password-protected admin UI
lib/                 Fetching, parsing, classification, storage, diffing, and notifications
scripts/             Scheduled checks, seeding, backfill, evaluation, and smoke tests
supabase/migrations/ Database schema and service-role grants
data/sites.json      Initial career page seed list
eval/                Labeled real/synthetic evaluation examples and results
docs/                Requirements, deployment, evaluation, and project notes
tests/               Vitest unit tests
.github/workflows/   Six-hour GitHub Actions schedule
```

## Requirements

- Node.js 22
- npm
- A Supabase project
- A Google Gemini API key and model name
- A Discord incoming webhook, for alerts

## Local Setup

### 1. Install dependencies

```bash
npm ci
```

### 2. Create the Supabase tables

In the Supabase SQL editor, run both migrations in order:

1. `supabase/migrations/001_init.sql`
2. `supabase/migrations/002_grants.sql`

Row-Level Security is enabled and no public policies are created. Server-side code uses the service-role key.

### 3. Configure environment variables

Copy [.env.example](.env.example) to `.env.local`:

```bash
copy .env.example .env.local
```

Fill in:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key |
| `GEMINI_MODEL` | Gemini model identifier |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key |
| `DISCORD_WEBHOOK_URL` | Discord incoming webhook URL |
| `ADMIN_PASSWORD` | Password accepted by the admin form |
| `MAX_MODEL_CALLS` | Optional model-call budget per check run |

Never expose `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` to browser code or commit `.env.local`.

### 4. Seed the initial sites

Edit [data/sites.json](data/sites.json), then run:

```bash
npx tsx scripts/seed-sites.ts --dry-run
npx tsx scripts/seed-sites.ts
```

The `--dry-run` flag validates and lists changes using an in-memory repository.

### 5. Start the app

```bash
npm run dev
```

Open `http://localhost:3000`. Use `/admin` to add pages; the page and all dashboard data are served by server-side Supabase access.

## Vercel Deployment

The dashboard and admin UI can be deployed to Vercel. Configure these project environment variables in **Vercel → Project → Settings → Environment Variables**:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ADMIN_PASSWORD`

Deploy the repository from Vercel using the Next.js framework preset. The Supabase service role key must remain server-only. Do not add it to browser code or a `NEXT_PUBLIC_` variable.

The dashboard reads data at request time and does not require a GitHub secret or Gemini credential to render. Scheduled page checks and Discord alerts are handled separately by the GitHub Actions workflow below.

## Scheduled Checks

The GitHub Actions workflow [.github/workflows/check.yml](.github/workflows/check.yml) runs at 17 minutes past every sixth hour and can also be started manually.

Configure these repository secrets:

- `GEMINI_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DISCORD_WEBHOOK_URL`

Configure `GEMINI_MODEL` as a repository variable.

Then run the workflow manually once to verify it. For full deployment and scheduling details, see [docs/DEPLOY.md](docs/DEPLOY.md).

## Useful Commands

```bash
npm run dev                         # Start Next.js locally
npm test                            # Run Vitest
npx tsc --noEmit                    # Type-check
npm run lint                        # Lint
npm run build                       # Production build

npx tsx scripts/run-check.ts --dry-run
npx tsx scripts/run-check.ts --only "Company Name" --limit 5
npx tsx scripts/run-check.ts --max-calls 5

npx tsx scripts/backfill.ts --dry-run --only "Company Name"
npx tsx scripts/db-smoke.ts
npx tsx scripts/test-discord.ts
```

`scripts/run-check.ts` supports `--dry-run`, `--only`, `--limit`, `--inject`, and `--max-calls`. Dry-run state is persisted in `.dry-run-state.json`.

`scripts/backfill.ts` reclassifies stored snapshot text without fetching pages or changing snapshots. It supports `--dry-run`, `--only`, `--limit`, `--quiet`, and `--max-calls`.

## Evaluation

The classifier is tested against labeled real and synthetic career-page text in [eval/](eval/) and [docs/EVAL.md](docs/EVAL.md).

Run the evaluation with:

```bash
npx tsx scripts/eval.ts --today 2026-12-09 --delay 6000
```

The most recent recorded result is in [docs/EVAL-RESULTS.md](docs/EVAL-RESULTS.md). The evaluation covers alert precision/recall, internship precision/recall, keyword-filter misses, title/deadline/link accuracy, and category-level decisions.

## Safety and Limitations

- Only static HTML career pages are supported; JavaScript-rendered and login-gated pages are out of scope.
- Fetches are capped at 2 MB and 15 seconds by default.
- Public URLs are required. Private, loopback, link-local, single-label, and credential-bearing hosts are rejected.
- Gemini output is treated as untrusted and is validated before storage.
- Gemini 429 responses pause remaining model calls for that run.
- A deadline or application link that Gemini cannot reliably find is stored as null.

## Contributing

Before changing behavior, run the targeted unit tests plus the repository-wide checks:

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

