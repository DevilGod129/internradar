import { Suspense } from "react";
import type { CSSProperties } from "react";
import { connection } from "next/server";
import { SupabaseRepository } from "@/lib/db.supabase";
import { isExpired } from "@/lib/deadline";
import SiteHeader from "./site-header";

const TZ = "Asia/Kathmandu";

type Tone = "ok" | "warn" | "bad" | "idle";

const STATUS: Record<string, { tone: Tone; label: string }> = {
  NO_INTERN_SIGNAL: { tone: "ok", label: "No internship wording" },

  BACKFILL: { tone: "ok", label: "Re-checked saved text" },
  SKIPPED_BUDGET: {
    tone: "warn",
    label: "Waiting for next check (classifier budget)",
  },
  BASELINE: { tone: "ok", label: "Starting point saved" },
  UNCHANGED: { tone: "ok", label: "No changes" },
  CHANGED: { tone: "ok", label: "Page changed" },
  REMOVALS_ONLY: { tone: "ok", label: "Some text removed" },
  RATE_LIMITED: { tone: "warn", label: "Paused, classifier quota used up" },
  SKIPPED_RATE_LIMITED: {
    tone: "warn",
    label: "Paused, classifier quota used up",
  },
  FETCH_ERROR: { tone: "bad", label: "Could not load the page" },
  MODEL_ERROR: {
    tone: "warn",
    label: "Could not check for internships, will retry",
  },
};

function describe(status: string | null): { tone: Tone; label: string } {
  if (!status) return { tone: "idle", label: "Not checked yet" };
  return (
    STATUS[status] ?? {
      tone: "idle",
      label: status.replaceAll("_", " ").toLowerCase(),
    }
  );
}

const TONE_BG: Record<Tone, string> = {
  ok: "bg-signal",
  warn: "bg-warn",
  bad: "bg-bad",
  idle: "border border-muted bg-transparent",
};

function ago(iso: string, nowMs: number): string {
  const seconds = Math.max(
    0,
    Math.round((nowMs - new Date(iso).getTime()) / 1000),
  );
  if (seconds < 90) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  return rtf.format(-Math.round(hours / 24), "day");
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: TZ,
    dateStyle: "medium",
  });
}

async function getDashboardData() {
  const repo = new SupabaseRepository();
  const [sites, postings] = await Promise.all([
    repo.listSitesWithLatestRun(),
    repo.listPostingsWithSiteNames({ limit: 50 }),
  ]);
  return { sites, postings };
}

type PostingItem = Awaited<
  ReturnType<typeof getDashboardData>
>["postings"][number];

function PostingRow({
  posting,
  closed,
}: {
  posting: PostingItem;
  closed: boolean;
}) {
  return (
    <li className="grid gap-3 py-5 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6">
      <div className={closed ? "opacity-70" : ""}>
        <p className="font-display text-lg font-semibold leading-snug">
          {posting.title}
        </p>
        <p className="mt-1 text-sm text-muted">{posting.siteName}</p>
        <p className="mt-1 text-sm">
          {!posting.stillListed ? (
            <span className="text-bad">No longer listed on the company page</span>
          ) : posting.deadline_text ? (
            <span className={closed ? "text-bad" : "text-signal"}>
              {closed ? "Deadline passed: " : "Apply by "}
              {posting.deadline_text}
            </span>
          ) : (
            <span className="text-muted">No deadline stated</span>
          )}
        </p>
        <p className="mt-1 text-xs text-muted">
          Found {fmtDate(posting.first_seen_at)}
        </p>
      </div>
      {posting.apply_url && !closed ? (
        <a
          href={posting.apply_url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex w-fit items-center rounded-md bg-signal px-4 py-2 text-sm font-semibold text-paper hover:opacity-90"
        >
          Apply
        </a>
      ) : null}
    </li>
  );
}

// Wall-clock time is read once per request (after connection()), never during a prerender.
function requestTimeMs(): number {
  return Date.now();
}

async function Dashboard() {
  await connection(); // request-time data: never prerendered at build
  const nowMs = requestTimeMs();
  const { sites, postings } = await getDashboardData();

  const rows = postings.map((posting) => ({
    posting,
    expired: isExpired(posting.deadline_text) || !posting.stillListed,
  }));
  const open = rows.filter((r) => !r.expired);
  const closed = rows.filter((r) => r.expired);

  const toned = sites.map((site) => ({
    site,
    ...describe(site.latestRun?.status ?? null),
  }));
  const count = (t: Tone) => toned.filter((x) => x.tone === t).length;

  let latest: string | null = null;
  for (const s of sites) {
    if (s.latestRun && (!latest || s.latestRun.started_at > latest))
      latest = s.latestRun.started_at;
  }

  const headline =
    open.length === 0
      ? "No internships open right now."
      : open.length === 1
        ? "1 internship is open."
        : `${open.length} internships are open.`;

  const summary =
    `Watching ${sites.length} career page${sites.length === 1 ? "" : "s"}. ` +
    (latest ? `Last check ${ago(latest, nowMs)}.` : "No checks yet.");

  const legendAll: { tone: Tone; n: number; text: string }[] = [
    { tone: "ok", n: count("ok"), text: "quiet" },
    { tone: "warn", n: count("warn"), text: "paused" },
    { tone: "bad", n: count("bad"), text: "failing" },
    { tone: "idle", n: count("idle"), text: "not checked yet" },
  ];
  const legend = legendAll.filter((x) => x.n > 0);

  const stripLabel = `Status of ${sites.length} watched pages: ${legend.map((l) => `${l.n} ${l.text}`).join(", ")}`;

  return (
    <>
      <section aria-labelledby="status-heading">
        <h1
          id="status-heading"
          className="font-display text-4xl font-semibold leading-[1.05] tracking-tight text-balance sm:text-5xl"
        >
          {headline}
        </h1>
        <p className="mt-3 max-w-prose text-lg text-muted">{summary}</p>

        <div
          role="img"
          aria-label={stripLabel}
          className="mt-6 flex flex-wrap gap-2"
        >
          {toned.map(({ site, tone, label }, i) => (
            <span
              key={site.id}
              title={`${site.name}: ${label}`}
              style={{ "--i": i } as CSSProperties}
              className={`blip size-3.5 rounded-full ${TONE_BG[tone]}`}
            />
          ))}
        </div>

        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {legend.map((l) => (
            <li key={l.tone} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${TONE_BG[l.tone]}`}
              />
              {l.n} {l.text}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="postings-heading" className="mt-14">
        <h2
          id="postings-heading"
          className="font-display text-2xl font-semibold tracking-tight"
        >
          Open internships
        </h2>
        {open.length === 0 ? (
          <p className="mt-3 max-w-prose text-muted">
            Nothing to apply for yet. When a watched page adds an internship, it
            appears here and a message is sent to Discord. The first check of
            each page only saves a starting point, so older listings are not
            reported.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {open.map(({ posting }) => (
              <PostingRow key={posting.id} posting={posting} closed={false} />
            ))}
          </ul>
        )}

        {closed.length > 0 ? (
          <details className="mt-6">
            <summary className="cursor-pointer text-sm text-muted hover:text-ink">
              Closed ({closed.length})
            </summary>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {closed.map(({ posting }) => (
                <PostingRow key={posting.id} posting={posting} closed />
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="pages-heading" className="mt-14">
        <h2
          id="pages-heading"
          className="font-display text-2xl font-semibold tracking-tight"
        >
          Watched pages
        </h2>
        {sites.length === 0 ? (
          <p className="mt-3 text-muted">
            No pages yet. Add one from the Admin page.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {toned.map(({ site, tone, label }) => (
              <li
                key={site.id}
                className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 shrink-0 rounded-full ${TONE_BG[tone]}`}
                  />
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-medium underline-offset-4 hover:underline"
                  >
                    {site.name}
                  </a>
                </div>
                <p className="pl-5 text-sm text-muted sm:pl-0">
                  {label}
                  {site.latestRun
                    ? `, ${ago(site.latestRun.started_at, nowMs)}`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function Page() {
  return (
    <>
      <SiteHeader page="dashboard" />
      <main className="mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <Suspense
          fallback={<p className="text-muted">Loading the latest results…</p>}
        >
          <Dashboard />
        </Suspense>
      </main>
      <footer className="mx-auto w-full max-w-4xl px-5 pb-10 text-sm text-muted sm:px-8">
        <p>Pages are checked every 6 hours. Times are in Nepal time.</p>
        <p className="mt-1">
          <a
            href="https://github.com/DevilGod129/internradar"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4 hover:text-ink"
          >
            Source on GitHub
          </a>
        </p>
      </footer>
    </>
  );
}
