# REQUIREMENTS — internradar
Goal: detect new internship postings on Nepali company career pages and alert via Discord.
MVP:
- R1 Seed ~12 company career URLs; admin can add/remove sites.
- R2 Scheduled check (GitHub Actions, every 6h): fetch, strip to text, hash, store snapshot.
- R3 On change: take added text only and classify with Gemini. Return a list of detected postings (usually 0 or 1, but possibly multiple), each containing {isInternship, title, deadline, applyUrl}. Validate the output with Zod.
- R4 Store postings in Supabase, deduped by company+title+url.
- R5 Discord webhook alert for each new internship posting; first run per site = baseline, no alert.
- R6 Dashboard: sites with last-checked time, status and detected postings.
- R7 Evaluation: ~30 labeled snapshots; report precision and recall of the classifier.
Non-functional:
- Polite fetching: robots.txt respected, 1.5s gap, identifiable user agent, one fetch per site per run.
- No secrets in the repo. LLM output never trusted unvalidated.
- A failing site must not stop the run; errors are logged per site.
Out of scope: Chrome extension, JS-rendered sites, login-gated pages, multi-user accounts, email alerts.
Acceptance: pointing a site at a test page, editing it to add an internship, and receiving one Discord alert within one run.