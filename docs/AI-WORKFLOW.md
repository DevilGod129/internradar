# How InternRadar was built with AI coding agents

This file records the process, who did what, and the mistakes the agents made that I caught. It is meant to be checked, not admired: every claim here can be verified in the commit history and the test suite.

## Roles

- **Cline in VS Code (free Gemini models).** Implemented most tasks from `docs/TASKS.md` after I approved a written plan for each one.
- **Claude, in a separate chat.** Used to plan the architecture, review Cline's plans and command output, and diagnose failures. It also wrote some modules that I pasted in and verified myself: the evaluation script, the keyword filter, the classifier provider chain and the dashboard pages.
- **Me.** Chose the project, wrote and approved the requirements and the task list, labeled the evaluation examples, ran every check on my own machine, reviewed diffs, and decided what to commit.

## The process

1. **Spec first.** `docs/REQUIREMENTS.md` has the goal, the minimum version, what is out of scope, and an acceptance test. `docs/TASKS.md` splits the work into small tasks with a check for each.
2. **Rules for agents.** `AGENTS.md` says: one task at a time, plan and wait for approval, no new dependencies without asking, never read `.env.local`, never write files through shell redirection, and never say a task is complete unless the real output of `npm test`, `npx tsc --noEmit`, `npm run lint` and `npm run build` is green.
3. **Plan, then act.** Each task started in Cline's Plan mode. I read the plan, rejected or changed parts of it, and only then switched to Act mode with an approval message listing the changes.
4. **Verify myself.** After every task I ran the four checks in my own terminal and read the diff. An agent's summary was never accepted as evidence.
5. **Handoff file.** `docs/HANDOFF.md` records the current state, so a new session or a different agent can continue after a quota break.
6. **Design brief.** `docs/DESIGN.md` fixes the palette, type, layout and motion rules, so UI work stays consistent between sessions.

## What the agents got wrong, and how it was caught

- **"Task complete" while work was missing.** The first fix for the page fetcher was reported done. It still followed redirects without re-checking `robots.txt`, had no error codes, and the test count had dropped from 9 to 5. I noticed the count, pasted the file for review, and sent a second, specific instruction.
- **A corrupted test file reported as green.** One agent run overwrote `tests/db.supabase.test.ts` with a shell command that stripped the quote characters, then reported all tests passing while one test file failed to parse and `tsc` was red. I ran the checks myself, replaced the file by hand, and added the "never claim a check passed" rule to `AGENTS.md`.
- **Dashboard that crashed.** The agent added `export const dynamic = 'force-dynamic'`, which Next 16 rejects when Cache Components is enabled. It reported the build as ready without running it. Fixed by reading data after `connection()` inside a `Suspense` boundary.
- **A dry run that tested half the pipeline.** The first dry-run mode started with an empty database, so every site was a baseline and the classifier and notifier never ran. I added saved dry-run state and an `--inject` option, restricted to dry runs, to push a synthetic posting through the whole pipeline.
- **A design bug no test found.** A career page I added myself contained an internship, and the app ignored it. The first check of a new site saved a baseline without classifying it, so anything already on the page was never reported. I found it by using the product, then wrote T011: classify on the first check, a notification cap, and a backfill script for existing sites.
- **A notifier that silently did nothing.** The backfill script always used the console notifier but still marked the posting as sent, so Discord never received it. I spotted the missing message, searched for the notifier wiring, and fixed it.
- **Hard-coded defaults.** A plan hard-coded a model name I had never tested. I required the model to come from configuration.
- **Provider differences.** Two models returned different text for the same deadline ("31 Dec 2026" and "Apply by 31 Dec 2026"). That would have created duplicate postings when the app switched models, so deadline text is now normalized in one place and covered by tests.
- **Shell mistakes.** Agents wrote Unix commands for a Windows PowerShell terminal. I added a shell note to `AGENTS.md` after the third occurrence.

## Working inside free-tier limits

The free Gemini tier allowed roughly 20 requests per model per day for my account, and every file read or edit by the agent counted as one. Habits that helped: write complete plans before acting, name the files to read, keep tasks small, switch models when one ran out, and write `HANDOFF.md` before stopping. A second free provider was not usable for the coding agent, because its per-minute token cap was smaller than the agent's context. The same constraint shaped the product itself: a keyword filter before any model call, a per-run call budget, a fallback chain, and "do not save the snapshot when classification fails".

## Choosing the model with data

The default model came from the evaluation, not a guess. On the 26 labeled examples, `gemini-3.5-flash-lite` classified every example correctly. `gemini-3.6-flash` timed out on 5 of 12 examples in a partial run. Results are in `docs/EVAL-RESULTS.md` and `docs/EVAL-RESULTS-3.6-flash-partial.md`. The evaluation has limits: it is small, labeled by me, and the open internships in it are synthetic.

## Safety checks

- `scripts/check-secrets.ps1` compares every secret in `.env.local` with the full Git history and the tracked files. Result before publishing: no leaks.
- Fetching honors `robots.txt` on every redirect hop, rejects non-public hosts, and identifies itself honestly.
- Model output is untrusted. It is wrapped as data, validated against a schema, and application links must be HTTP or HTTPS.

## What I would do differently

Write the baseline behavior into the requirements before building (the missed-first-posting bug was a specification gap, not a coding slip). Start the evaluation set earlier. Keep a short log of every false "done" claim from an agent from day one.