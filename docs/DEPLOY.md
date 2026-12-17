# Deployment

InternRadar has two parts that deploy separately.

- **Dashboard and admin form:** Next.js app on Vercel. It reads Supabase at request time.
- **Checker:** `scripts/run-check.ts`, run by GitHub Actions every six hours.

Both use the same Supabase project.

## 1. Supabase

1. Create a free project.
2. In the SQL editor, run `supabase/migrations/001_init.sql`, then `supabase/migrations/002_grants.sql`.
3. Copy the project URL and the service-role (secret) key from Project Settings, API.

Row Level Security is on and no public policies exist. Only server code using the service-role key can read or write. Never put that key in browser code or in a variable that starts with `NEXT_PUBLIC_`.

Free Supabase projects pause after about a week of no activity. The scheduled checker keeps the project active.

## 2. Vercel (dashboard)

1. Import the repository in Vercel. The Next.js preset is detected.
2. Set exactly these environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`.
3. Deploy, then check: the dashboard lists sites, `/admin` rejects a wrong password after about a second, and a correct password with a public URL adds a site.

Do not add the Gemini key or the Discord webhook to Vercel. The dashboard does not use them.

`ADMIN_PASSWORD` must be long and random (20 or more characters). Generate one in PowerShell:

```powershell
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

## 3. GitHub Actions (checker)

The workflow `.github/workflows/check.yml` runs at 17 minutes past every sixth hour and can be started manually. It uses repository secrets and variables, not environment secrets.

Secrets (Settings, Secrets and variables, Actions, Secrets):

| Name                        | Purpose                                                           |
| --------------------------- | ----------------------------------------------------------------- |
| `GEMINI_API_KEY`            | Gemini key. Use a different key from the one in your coding agent |
| `SUPABASE_URL`              | Project URL                                                       |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key                                                  |
| `DISCORD_WEBHOOK_URL`       | Alert channel                                                     |
| `GROQ_API_KEY`              | Optional fallback provider                                        |

Variables (same page, Variables tab):

| Name                    | Purpose                                             |
| ----------------------- | --------------------------------------------------- |
| `GEMINI_MODEL`          | Primary model id                                    |
| `GEMINI_FALLBACK_MODEL` | Optional. Leave empty to skip                       |
| `GROQ_MODEL`            | Optional, for example `openai/gpt-oss-120b`         |
| `GH_MODELS_MODEL`       | Optional GitHub Models id in `publisher/model` form |
| `ENABLE_RULES_FALLBACK` | Optional. `1` allows the unverified rules-only step |

The workflow asks for `models: read` so GitHub Models works with the built-in token. A provider with a missing key or model is skipped.

To run it manually: Actions tab, "Check internship sites", Run workflow. The run's Summary tab shows counts. A run fails (exit code 2) only when every checked site failed.

To stop it: Actions tab, the workflow, the three-dot menu, Disable workflow. GitHub also pauses scheduled workflows after 60 days without repository activity.

## 4. Managing sites

Add pages with the admin form or `data/sites.json` plus `npx tsx scripts/seed-sites.ts`. To stop checking a site without losing its history, run in the Supabase SQL editor:

```sql
update sites set active = false where name = 'Company Name';
```

Set it back to `true` to resume. Deleting a site (`delete from sites where name = '...'`) also deletes its snapshot and postings, and the site must be removed from `data/sites.json` or the next seed adds it again.

## 5. Troubleshooting

| Symptom                                        | Likely cause and fix                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Postgres error 42501                           | Grants missing. Run `002_grants.sql`                                                                                     |
| `MODEL_RATE_LIMITED` in logs                   | Model quota used up. The run skips model calls and leaves snapshots unsaved, so the next run retries                     |
| `SKIPPED_BUDGET`                               | The per-run call budget (`MAX_MODEL_CALLS`, default shown in `lib/runCheck.ts`) was reached. The rest continues next run |
| `FETCH_ERROR` with `NETWORK_ERROR` on one site | That server resets or times out connections from the network in use. Pause the site after three failures in a row        |
| Workflow red, exit code 2                      | Every site failed. Check network, Supabase status, then the run log                                                      |
| Dashboard empty or error                       | Check the three Vercel variables and that Supabase is not paused                                                         |

## 6. Rotating a secret

If a secret may have been exposed: create a new one at the provider, update `.env.local`, the GitHub secret and the Vercel variable, and delete the old one. Run `scripts/check-secrets.ps1` to confirm no secret is in the Git history.
