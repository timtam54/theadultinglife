"use client";

import { useCallback, useState } from "react";

/*
 * Missing or invalid form input is reported AT the field: the field is
 * outlined in red, the message sits right under it, and the page scrolls to
 * it with the cursor in it — never only as a note at the bottom of the form.
 * Server or connection errors can still use a general message.
 *
 *   const fe = useFieldErrors<"date" | "amount">("receipt");
 *   if (!date) return fe.flag("date", "Please enter the date.");
 *   <div id={fe.idFor("date")}>
 *     <input className={inputCls + fieldErrorRing(fe.errFor("date"))}
 *            onChange={(e) => { setDate(e.target.value); fe.clear("date"); }} />
 *     <FieldErrorText message={fe.errFor("date")} />
 *   </div>
 */
export function useFieldErrors<F extends string>(prefix: string) {
  const [errors, setErrors] = useState<Partial<Record<F, string>>>({});

  const idFor = useCallback((field: F) => `${prefix}-field-${field}`, [prefix]);

  /** Shows the message at the field, scrolls to it and focuses its input. */
  const flag = useCallback(
    (field: F, message: string) => {
      setErrors({ [field]: message } as Partial<Record<F, string>>);
      requestAnimationFrame(() => {
        const el = document.getElementById(idFor(field));
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const input = el.matches("input, textarea, select")
          ? (el as HTMLElement)
          : el.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button");
        input?.focus({ preventScroll: true });
      });
    },
    [idFor]
  );

  /** Clears one field's message (on change), or all of them. */
  const clear = useCallback((field?: F) => {
    setErrors((prev) => {
      if (!field) return Object.keys(prev).length ? {} : prev;
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const errFor = useCallback((field: F) => errors[field], [errors]);

  return { errors, flag, clear, idFor, errFor, hasErrors: Object.keys(errors).length > 0 };
}

/** The red outline for a field (or a group of choices) with an error. */
export function fieldErrorRing(message: string | undefined | null): string {
  return message ? " border-red-500 ring-2 ring-red-200" : "";
}

/** The message under a field. Renders nothing when there's no error. */
export function FieldErrorText({ message, className = "" }: { message?: string | null; className?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className={"mt-1.5 text-sm font-medium text-red-700 " + className}>
      {message}
    </p>
  );
}
