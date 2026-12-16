"use client";

import { useActionState, useEffect, useRef, useTransition } from "react";
import { addSiteAction } from "./actions";

const inputClass =
  "mt-1.5 w-full rounded-md border border-line bg-paper px-3 py-2.5 text-base text-ink placeholder:text-muted/70 " +
  "focus-visible:border-signal disabled:opacity-60";

export default function AddSiteForm() {
  const [state, formAction, isPending] = useActionState(addSiteAction, null);
  const [isTransition, startTransition] = useTransition();
  const submitting = isPending || isTransition;
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.status === "success") {
      formRef.current?.reset();
    }
  }, [state]);
  const nameError = state?.fieldErrors?.name?.[0];
  const urlError = state?.fieldErrors?.url?.[0];
  const passwordError = state?.fieldErrors?.password?.[0];
  const formError =
    state && state.status === "error" && state.message && !state.fieldErrors
      ? state.message
      : null;

  return (
    <form
      action={formAction}
      ref={formRef}
      // Submit through a transition so React does not clear the fields after an error.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => {
          formAction(data);
        });
      }}
      className="rounded-lg border border-line bg-surface p-5 sm:p-6"
      noValidate
    >
      <div>
        <label htmlFor="name" className="text-sm font-medium">
          Company name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="off"
          disabled={submitting}
          maxLength={60}
          placeholder="e.g. Fusemachines"
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "name-error" : undefined}
          className={inputClass}
        />
        {nameError ? (
          <p id="name-error" role="alert" className="mt-1.5 text-sm text-bad">
            {nameError}
          </p>
        ) : null}
      </div>

      <div className="mt-5">
        <label htmlFor="url" className="text-sm font-medium">
          Career page address
        </label>
        <input
          id="url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          disabled={submitting}
          maxLength={200}
          placeholder="https://example.com/careers"
          aria-invalid={urlError ? true : undefined}
          aria-describedby={urlError ? "url-error" : "url-hint"}
          className={inputClass}
        />
        {urlError ? (
          <p id="url-error" role="alert" className="mt-1.5 text-sm text-bad">
            {urlError}
          </p>
        ) : (
          <p id="url-hint" className="mt-1.5 text-sm text-muted">
            The page where the company lists its openings.
          </p>
        )}
      </div>

      <div className="mt-5">
        <label htmlFor="password" className="text-sm font-medium">
          Admin password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          disabled={submitting}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? "password-error" : undefined}
          className={inputClass}
        />
        {passwordError ? (
          <p
            id="password-error"
            role="alert"
            className="mt-1.5 text-sm text-bad"
          >
            {passwordError}
          </p>
        ) : null}
      </div>

      {formError ? (
        <p role="alert" className="mt-5 text-sm text-bad">
          {formError}
        </p>
      ) : null}
      {state && state.status === "success" ? (
        <p role="status" className="mt-5 text-sm text-signal">
          {state.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="mt-6 inline-flex w-full items-center justify-center rounded-md bg-signal px-5 py-2.5 text-base font-semibold text-paper hover:opacity-90 disabled:opacity-60 sm:w-auto"
      >
        {submitting ? "Adding…" : "Add page"}
      </button>
    </form>
  );
}
