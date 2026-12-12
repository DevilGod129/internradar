import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { SupabaseRepository } from "@/lib/db.supabase";
import { isExpired } from "@/lib/deadline";

const TZ = "Asia/Kathmandu";

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: TZ,
    dateStyle: "medium",
    timeStyle: "short",
  });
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

const STATUS_STYLES: Record<string, string> = {
  BASELINE: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  UNCHANGED:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  CHANGED:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  REMOVALS_ONLY:
    "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  RATE_LIMITED:
    "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  SKIPPED_RATE_LIMITED:
    "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  FETCH_ERROR: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  MODEL_ERROR: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
};

function StatusBadge({ status }: { status: string | null }) {
  if (!status)
    return <span className="text-xs text-zinc-400">Not yet run</span>;
  const style =
    STATUS_STYLES[status] ??
    "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}
    >
      {status.replaceAll("_", " ").toLowerCase()}
    </span>
  );
}

function Card({
  title,
  value,
  subtitle,
}: {
  title: string;
  value: React.ReactNode;
  subtitle: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
        {title}
      </p>
      <p className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        {value}
      </p>
      <p className="mt-1 text-xs text-zinc-500">{subtitle}</p>
    </div>
  );
}

function EmptyState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center dark:border-zinc-700">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
      {hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

async function Dashboard() {
  await connection(); // request-time data: never prerendered at build
  const { sites, postings } = await getDashboardData();

  const rows = postings.map((p) => ({
    posting: p,
    expired: isExpired(p.deadline_text),
  }));
  const openCount = rows.filter((r) => !r.expired).length;

  let lastRun: { started_at: string; status: string } | null = null;
  for (const site of sites) {
    const run = site.latestRun;
    if (!run) continue;
    if (!lastRun || run.started_at > lastRun.started_at) {
      lastRun = { started_at: run.started_at, status: run.status };
    }
  }

  return (
    <>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card
          title="Sites tracked"
          value={sites.length}
          subtitle="company career pages"
        />
        <Card
          title="Postings found"
          value={postings.length}
          subtitle="internships detected so far"
        />
        <Card
          title="Still open"
          value={openCount}
          subtitle="deadline not passed or unknown"
        />
        <Card
          title="Last check"
          value={lastRun ? fmtDateTime(lastRun.started_at) : "—"}
          subtitle={
            lastRun
              ? `status: ${lastRun.status.replaceAll("_", " ").toLowerCase()}`
              : "no runs yet"
          }
        />
      </div>

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Detected postings
        </h2>
        {rows.length === 0 ? (
          <EmptyState
            message="No internship postings detected yet."
            hint="The first check of each site only records a baseline; alerts start from the next change."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Deadline</th>
                  <th className="px-4 py-3 font-medium">Apply</th>
                  <th className="px-4 py-3 font-medium">First seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {rows.map(({ posting, expired }) => (
                  <tr key={posting.id}>
                    <td className="px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                      {posting.title}
                    </td>
                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">
                      {posting.siteName}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-zinc-700 dark:text-zinc-300">
                        {posting.deadline_text ?? "Not stated"}
                      </span>
                      {expired ? (
                        <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                          expired
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {posting.apply_url ? (
                        <a
                          href={posting.apply_url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
                        >
                          Apply
                        </a>
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-zinc-500">
                      {fmtDate(posting.first_seen_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Tracked sites
        </h2>
        {sites.length === 0 ? (
          <EmptyState
            message="No sites tracked yet."
            hint="Add one from the Admin page."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-3 font-medium">Site</th>
                  <th className="px-4 py-3 font-medium">Last check</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {sites.map((site) => (
                  <tr key={site.id}>
                    <td className="px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                      {site.name}
                    </td>
                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">
                      {site.latestRun
                        ? fmtDateTime(site.latestRun.started_at)
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={site.latestRun?.status ?? null} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default function Page() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              InternRadar
            </h1>
            <p className="text-sm text-zinc-500">
              Watches Nepali company career pages and alerts when a new
              internship appears.
            </p>
          </div>
          <nav className="flex items-center gap-2">
            <Link
              href="/admin"
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Admin
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Suspense
          fallback={<p className="text-sm text-zinc-500">Loading dashboard…</p>}
        >
          <Dashboard />
        </Suspense>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-zinc-500 sm:px-6">
        Times are shown in Nepal time. Checks run every 6 hours.{" "}
        <a
          href="https://github.com/DevilGod129/internradar"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4"
        >
          Source on GitHub
        </a>
      </footer>
    </div>
  );
}
