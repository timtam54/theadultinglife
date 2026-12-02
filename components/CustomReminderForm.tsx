"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SmartTextarea } from "@/components/SmartTextarea";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import type { Recurrence } from "@/lib/db/types";
import { FieldErrorText, fieldErrorRing, useFieldErrors } from "@/components/FieldErrors";

interface RecordOption {
  id: string;
  title: string;
  categoryLabel: string;
}

export function CustomReminderForm({
  records = [],
}: {
  records?: RecordOption[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [recurrence, setRecurrence] = useState<Recurrence | "">("");
  const [recordId, setRecordId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<"title" | "dueDate">("custom-reminder");
  const [submitting, setSubmitting] = useState(false);
  const isDirty = !!(title || dueDate || notes || recurrence || recordId);
  const { markSaved } = useUnsavedChangesGuard(isDirty);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    fe.clear();
    if (!title.trim()) {
      fe.flag("title", "Give the reminder a title.");
      return;
    }
    if (!dueDate) {
      fe.flag("dueDate", "Choose the date it's due.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/custom-reminders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          dueDate,
          notes: notes.trim() || null,
          recurrence: recurrence || null,
          recordId: recordId || null,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error ?? "Something went wrong.");
        return;
      }
      markSaved();
      router.push("/reminders");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 max-w-xl">
      <div id={fe.idFor("title")}>
        <label className="block text-sm mb-1">Title</label>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            fe.clear("title");
          }}
          placeholder="e.g. Car service, Book flu jab, Renew visa"
          className={"w-full h-11 rounded-xl border border-tal-line px-3 bg-white" + fieldErrorRing(fe.errFor("title"))}
        />
        <FieldErrorText message={fe.errFor("title")} />
      </div>

      <div id={fe.idFor("dueDate")}>
        <label className="block text-sm mb-1">Due date</label>
        <input
          type="date"
          required
          value={dueDate}
          onChange={(e) => {
            setDueDate(e.target.value);
            fe.clear("dueDate");
          }}
          className={"h-11 rounded-xl border border-tal-line px-3 bg-white" + fieldErrorRing(fe.errFor("dueDate"))}
        />
        <FieldErrorText message={fe.errFor("dueDate")} />
      </div>

      <div>
        <label className="block text-sm mb-1">Repeat</label>
        <select
          value={recurrence}
          onChange={(e) => setRecurrence(e.target.value as Recurrence | "")}
          className="h-11 rounded-xl border border-tal-line px-3 bg-white"
        >
          <option value="">Don&apos;t repeat</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
          <option value="yearly">Every year</option>
        </select>
      </div>

      {records.length > 0 && (
        <div>
          <label className="block text-sm mb-1">Link to a record (optional)</label>
          <select
            value={recordId}
            onChange={(e) => setRecordId(e.target.value)}
            className="w-full h-11 rounded-xl border border-tal-line px-3 bg-white"
          >
            <option value="">None</option>
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} · {r.categoryLabel}
              </option>
            ))}
          </select>
          <p className="text-xs text-tal-plum-soft mt-1">
            Clicking the reminder will take you straight to the record.
          </p>
        </div>
      )}

      <div>
        <label className="block text-sm mb-1">Notes (optional)</label>
        <SmartTextarea
          value={notes}
          onChange={setNotes}
          rows={4}
          placeholder="Anything you want to remember about it."
          ariaLabel="Notes"
        />
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="h-11 px-5 rounded-xl bg-black text-white font-medium disabled:opacity-60"
        >
          {submitting ? "Saving…" : "Save reminder"}
        </button>
      </div>
    </form>
  );
}
