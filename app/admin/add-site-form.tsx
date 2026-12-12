'use client'

import { useActionState, useTransition } from 'react';
import { addSiteAction } from './actions';

export default function AddSiteForm() {
  const [state, formAction, isPending] = useActionState(addSiteAction, null);
  const [isTransition, startTransition] = useTransition();

  const submitting = isPending || isTransition;

  return (
    <form
      action={formAction}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(() => {
          formAction(new FormData(e.currentTarget));
        });
      }}
    >
      <div className="bg-card p-4 rounded-lg border border-border/50 shadow-sm">
        <h2 className="text-sm font-semibold text-foreground mb-3">Add a site to track</h2>

        <div className="space-y-2">
          <label htmlFor="name" className="text-xs font-medium text-foreground/70">
            Site name
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="off"
            disabled={submitting}
            className="w-full rounded border border-input bg-background px-3 py-2 text-sm placeholder:text-foreground/40 focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-70"
            placeholder="e.g. Fusemachines"
            maxLength={60}
          />
          {state?.fieldErrors?.name && (
            <p className="text-xs text-destructive">{state.fieldErrors.name[0]}</p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="url" className="text-xs font-medium text-foreground/70">
            Career page URL
          </label>
          <input
            id="url"
            name="url"
            type="url"
            autoComplete="off"
            disabled={submitting}
            className="w-full rounded border border-input bg-background px-3 py-2 text-sm placeholder:text-foreground/40 focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-70"
            placeholder="https://example.com/careers"
            maxLength={200}
          />
          {state?.fieldErrors?.url && (
            <p className="text-xs text-destructive">{state.fieldErrors.url[0]}</p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="password" className="text-xs font-medium text-foreground/70">
            Admin password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            disabled={submitting}
            className="w-full rounded border border-input bg-background px-3 py-2 text-sm placeholder:text-foreground/40 focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-70"
            placeholder="••••••••"
          />
          {state?.fieldErrors?.password && (
            <p className="text-xs text-destructive">{state.fieldErrors.password[0]}</p>
          )}
        </div>

        {state && state.status === 'error' && state.message && !state.fieldErrors && (
          <p className="text-xs text-destructive">{state.message}</p>
        )}
        {state && state.status === 'success' && (
          <p className="text-xs text-green-700 dark:text-green-400">{state.message}</p>
        )}
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center justify-center rounded-md border border-transparent bg-primary px-4 py-2 text-sm font-medium text-primary-shadow shadow-sm hover:bg-primary/90 disabled:opacity-60 disabled:pointer-events-none transition"
      >
        {submitting ? 'Adding…' : 'Add site'}
      </button>
    </form>
  );
}
