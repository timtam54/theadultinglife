"use client";

import { useEffect, useState } from "react";
import { GuardedLink as Link } from "@/components/GuardedLink";

interface Props {
  value: string;
  onChange: (instanceId: string) => void;
  linkedSubcategoryId: string;
  linkedLabelFields: string[];
  targetUserId?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

// Dropdown whose options come from another folder's repeater entries.
// Fetches via /api/linked-entries/[subcategoryId] on mount. The selected
// value is the source entry's instance_id — stable across renames of the
// display fields.
export function LinkedEntryInput({
  value,
  onChange,
  linkedSubcategoryId,
  linkedLabelFields,
  targetUserId,
  ariaLabel,
  disabled,
}: Props) {
  const [entries, setEntries] = useState<{ instance_id: string; label: string }[] | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!linkedSubcategoryId) return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({
          labelFields: linkedLabelFields.join(","),
        });
        if (targetUserId) qs.set("targetUserId", targetUserId);
        const res = await fetch(
          `/api/linked-entries/${encodeURIComponent(linkedSubcategoryId)}?${qs.toString()}`
        );
        if (!res.ok) throw new Error("load_failed");
        const body = (await res.json()) as {
          entries: { instance_id: string; label: string }[];
        };
        if (!cancelled) setEntries(body.entries);
      } catch {
        if (!cancelled) setError("Couldn't load options.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [linkedSubcategoryId, linkedLabelFields, targetUserId]);

  const empty = entries !== null && entries.length === 0;

  // Nothing to pick from yet: say where entries come from and link there
  // (for the same family member), instead of an empty dropdown.
  if (empty && !value) {
    const category = linkedSubcategoryId.split(".")[0];
    const href =
      `/records/${category}/${encodeURIComponent(linkedSubcategoryId)}` +
      (targetUserId ? `?user=${encodeURIComponent(targetUserId)}` : "");
    return (
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-tal-plum flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1">Nothing to link yet — add one first, then come back.</span>
        <Link
          href={href}
          className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-black text-white text-sm font-medium hover:bg-tal-plum"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          Add one
        </Link>
      </div>
    );
  }

  return (
    <div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        disabled={disabled || entries === null}
        className="w-full h-11 rounded-xl border border-tal-line px-3 text-sm bg-white disabled:opacity-60"
      >
        <option value="">
          {entries === null ? "Loading…" : empty ? "No entries to pick from" : "—"}
        </option>
        {entries?.map((e) => (
          <option key={e.instance_id} value={e.instance_id}>
            {e.label}
          </option>
        ))}
      </select>
      {error && (
        <div className="mt-1 text-xs text-red-700">{error}</div>
      )}
    </div>
  );
}
