import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { SupabaseRepository } from "@/lib/db.supabase";
import AddSiteForm from "./add-site-form";
import SiteHeader from "../site-header";

export const metadata: Metadata = {
  title: "Admin — InternRadar",
  robots: { index: false, follow: false },
};

async function SitesList() {
  await connection(); // request-time data
  const sites = await new SupabaseRepository().listSites();

  if (sites.length === 0) {
    return (
      <p className="mt-3 text-muted">No pages yet. Add the first one above.</p>
    );
  }

  return (
    <ul className="mt-4 divide-y divide-line border-y border-line">
      {sites.map((site) => (
        <li
          key={site.id}
          className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr_auto] sm:items-baseline sm:gap-6"
        >
          <span className="font-medium">{site.name}</span>
          <a
            href={site.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 truncate text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            {site.url}
          </a>
          <span className="text-sm text-muted">
            {site.active ? "Active" : "Paused"}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function AdminPage() {
  return (
    <>
      <SiteHeader page="admin" />
      <main className="mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Add a career page
        </h1>
        <p className="mt-3 max-w-prose text-muted">
          Paste the page where a company lists its openings. The first check
          saves a starting point and sends no alert. After that, changes are
          checked for internships every 6 hours.
        </p>

        <div className="mt-8 max-w-xl">
          <AddSiteForm />
        </div>

        <section aria-labelledby="sites-heading" className="mt-14">
          <h2
            id="sites-heading"
            className="font-display text-2xl font-semibold tracking-tight"
          >
            Watched pages
          </h2>
          <Suspense
            fallback={<p className="mt-3 text-muted">Loading pages…</p>}
          >
            <SitesList />
          </Suspense>
        </section>
      </main>
    </>
  );
}
