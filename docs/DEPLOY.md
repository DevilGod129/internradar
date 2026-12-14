# Deploy — internradar scheduled check

T008 runs `scripts/run-check.ts` on a schedule via GitHub Actions so internship
sites are checked without a developer machine.

## Secrets and variable

Add these in **GitHub → Settings → Secrets and variables → Actions**.

**Repository secrets** (values are encrypted; never shown in logs):

- `GEMINI_API_KEY` — Gemini API key (use a key separate from Cline's)
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (server-only)
- `DISCORD_WEBHOOK_URL` — Discord incoming webhook URL

**Repository variable:**

- `GEMINI_MODEL` — a model you tested in AI Studio (e.g. `gemini-2.5-flash`)

Use **repository secrets/variables**, not environment secrets. Nothing is echoed
and the job performs no debug logging of environment values.

## Run the workflow manually

1. Go to **Actions** in the repository.
2. Select the **Check internship sites** workflow from the left sidebar.
3. Click **Run workflow** → **Run workflow** button (the `workflow_dispatch` trigger).
4. Watch the job; the final step prints a short run summary and appends a
   markdown table to the job step summary.

## Disable the workflow

- In **Actions**, select the **Check internship sites** workflow, open the
  three-dot menu (⋮) next to **Run workflow**, and choose **Disable workflow**.
- Or remove/rename `.github/workflows/check.yml` and push.

## Scheduled runs and inactivity

GitHub pauses scheduled (`schedule`) workflows after **60 days of repository
inactivity**. If the cron stops firing, trigger a manual run above (or push any
commit) to resume it.

## Environment

The `npm ci` step never sees the secrets — they are only injected into the
`npx tsx scripts/run-check.ts` step via `env:`. No `.env.local` is read.

## Supabase rules:

Run supabase/migrations/001_init.sql, then 002_grants.sql, in the Supabase SQL editor.
