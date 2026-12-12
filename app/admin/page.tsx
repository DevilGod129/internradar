import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import type { Metadata } from 'next';
import { SupabaseRepository } from '@/lib/db.supabase';
import AddSiteForm from './add-site-form';

export const metadata: Metadata = {
  title: 'Admin — InternRadar',
  robots: { index: false, follow: false },
};

async function SitesTable() {
  await connection(); // request-time data
  const repo = new SupabaseRepository();
  const sites = await repo.listSites();

  if (sites.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
        No sites yet.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900">
          <tr>
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">URL</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {sites.map((site) => (
            <tr key={site.id}>
              <td className="px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">{site.name}</td>
              <td className="max-w-[260px] truncate px-4 py-3">
                <a
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
                >
                  {site.url}
                </a>
              </td>
              <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">{site.active ? 'Active' : 'Inactive'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">InternRadar — Admin</h1>
            <p className="text-sm text-zinc-500">Add a career page to watch.</p>
          </div>
          <Link
            href="/"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Dashboard
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        <section className="max-w-xl">
          <AddSiteForm />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Tracked sites</h2>
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading sites…</p>}>
            <SitesTable />
          </Suspense>
        </section>
      </main>
    </div>
  );
}