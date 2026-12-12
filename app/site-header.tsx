import Link from 'next/link';

function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" className="text-signal">
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.35" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.6" />
      <path d="M16 16 L28 9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.5" fill="currentColor" />
    </svg>
  );
}

export default function SiteHeader({ page }: { page: 'dashboard' | 'admin' }) {
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-5 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-3">
          <Mark />
          <span className="font-display text-xl font-semibold tracking-tight">InternRadar</span>
        </Link>
        <nav aria-label="Primary" className="text-sm">
          {page === 'admin' ? (
            <Link href="/" className="text-muted underline-offset-4 hover:text-ink hover:underline">
              Dashboard
            </Link>
          ) : (
            <Link href="/admin" className="text-muted underline-offset-4 hover:text-ink hover:underline">
              Admin
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}