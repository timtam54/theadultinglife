"use client";

import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { AiConsentGate } from "@/components/AiConsentGate";
import { AiDisclaimer } from "@/components/AiDisclaimer";
import { useAiConsent } from "@/hooks/useAiConsent";
import { useRouter } from "next/navigation";
import type { PageQuestionRow } from "@/lib/db/types";
import { PassportPreview } from "./PassportPreview";
import { ShareButton } from "./ShareButton";
import { SmartTextarea } from "./SmartTextarea";
import { AddressInput } from "./AddressInput";
import { FileFieldInput, type FileScanResult } from "./FileFieldInput";
import { LinkedEntryInput } from "./LinkedEntryInput";
import { TransactionsTable } from "./TransactionsTable";
import {
  getRepeaterArchive,
  isDateInPast,
  todayAsDateInput,
} from "@/lib/repeater-archive";
import { formatQuestionValue } from "@/lib/services/format-question-value";
import { FORM_NOTICES } from "@/lib/form-notices";
import { ScanDemoButton } from "@/components/ScanDemoButton";
import { FormCoachButton } from "@/components/FormCoach";
import { FORM_COACHES } from "@/lib/form-coaches";
import { EntryPhotos } from "@/components/EntryPhotos";
import { ScriptMedicationLink } from "@/components/ScriptMedicationLink";
import { LinkedChildren } from "@/components/LinkedChildren";
import { WagesToBudget } from "@/components/WagesToBudget";
import { LoanPayoffEstimate } from "@/components/LoanPayoffEstimate";
import { ProjectInvestmentButton } from "@/components/InvestmentCalculator";
import { NEW_ENTRY_EVENT, type NewEntryDetail } from "@/lib/form-events";
import { PdfActions, folderPdfUrl } from "@/components/PdfActions";
import { scanResultToAnswersPatch } from "@/lib/scan-mapping";
import { confirmDialog } from "@/components/confirm-dialog";

// General Information Form: one form serves both adults and children.
// The `kind` dropdown drives which of these two lists is hidden. Keep
// in sync with scripts/seed-general-info-child-fields.ts.
const GENERAL_INFO_ADULT_ONLY_IDS = new Set<string>([
  "general_information.maiden_name",
  "general_information.mailing_address",
  "general_information.drivers_licence_number",
  "general_information.drivers_licence_expiry",
  "general_information.wedding_certificate_number",
  "general_information.usi",
  "general_information.company_name",
  "general_information.business_address",
  "general_information.job_title",
  "general_information.work_phone",
  "general_information.work_email",
  "general_information.manager_name",
  "general_information.manager_phone",
  "general_information.supervisor_name",
  "general_information.supervisor_phone",
]);
const GENERAL_INFO_CHILD_ONLY_IDS = new Set<string>([
  "general_information.school_name",
  "general_information.year_level",
  "general_information.school_phone",
  "general_information.teacher_name",
]);

function isVisible(
  q: PageQuestionRow,
  answers: Record<string, string | null>
): boolean {
  if (q.page_group !== "general_information") return true;
  const kind = answers["general_information.kind"] ?? "adult";
  if (kind === "child" && GENERAL_INFO_ADULT_ONLY_IDS.has(q.id)) return false;
  if (kind !== "child" && GENERAL_INFO_CHILD_ONLY_IDS.has(q.id)) return false;
  return true;
}

const COL_SPAN: Record<number, string> = {
  1: "md:col-span-1",
  2: "md:col-span-2",
  3: "md:col-span-3",
  4: "md:col-span-4",
  5: "md:col-span-5",
  6: "md:col-span-6",
  7: "md:col-span-7",
  8: "md:col-span-8",
  9: "md:col-span-9",
  10: "md:col-span-10",
  11: "md:col-span-11",
  12: "md:col-span-12",
};
const COL_START: Record<number, string> = {
  1: "md:col-start-1",
  2: "md:col-start-2",
  3: "md:col-start-3",
  4: "md:col-start-4",
  5: "md:col-start-5",
  6: "md:col-start-6",
  7: "md:col-start-7",
  8: "md:col-start-8",
  9: "md:col-start-9",
  10: "md:col-start-10",
  11: "md:col-start-11",
  12: "md:col-start-12",
};

/** DOM id of a question's field on the page (for "go to this field"). */
const fieldDomId = (questionId: string) => `pf-field-${questionId}`;

function isEmptyRequired(q: PageQuestionRow, value: string | null | undefined): boolean {
  return q.required && (value === null || value === undefined || String(value).trim() === "");
}

/** Scrolls to a field and puts the cursor in it. */
function goToField(questionId: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(fieldDomId(questionId));
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select")?.focus({ preventScroll: true });
  });
}

/**
 * Places a form's fields on the 12-column grid. Each field keeps its row
 * (row_order) and left-to-right order, but the layout is worked out here
 * rather than trusted from col_start: fields added to a folder later often
 * overlap others on the same row, and the browser then pushes each clash
 * down a line and further right — a staircase. Clashing fields go onto
 * another line of the same row instead, and every line starts at the left
 * edge (no indented lone fields).
 */
function layoutFields<T extends PageQuestionRow>(qs: T[]): { q: T; cls: string }[] {
  const rows = new Map<number, { q: T; i: number }[]>();
  qs.forEach((q, i) => {
    const r = rows.get(q.row_order) ?? [];
    r.push({ q, i });
    rows.set(q.row_order, r);
  });
  const out: { q: T; cls: string }[] = [];
  for (const row of [...rows.keys()].sort((a, b) => a - b).map((k) => rows.get(k)!)) {
    const items = row
      .map(({ q, i }) => {
        const span = Math.min(12, Math.max(1, q.col_span || 12));
        const start = Math.min(13 - span, Math.max(1, q.col_start || 1));
        return { q, i, span, start };
      })
      .sort((a, b) => a.start - b.start || a.i - b.i);
    const lines: { used: boolean[]; items: typeof items }[] = [];
    for (const it of items) {
      const cols = Array.from({ length: it.span }, (_, k) => it.start + k);
      let line = lines.find((l) => cols.every((c) => !l.used[c]));
      if (!line) {
        line = { used: [], items: [] };
        lines.push(line);
      }
      for (const c of cols) line.used[c] = true;
      line.items.push(it);
    }
    for (const line of lines) {
      let col = 1;
      for (const it of line.items) {
        out.push({ q: it.q, cls: `col-span-12 ${COL_SPAN[it.span]} ${COL_START[col]}` });
        col += it.span;
      }
    }
  }
  return out;
}

type UploadIntent = "ai" | "document" | "portrait";

const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;

function isImageFile(f: File): boolean {
  if (f.type.startsWith("image/")) return true;
  return IMAGE_EXT.test(f.name);
}

function summariseScanOutcome(
  questions: PageQuestionRow[],
  patch: Record<string, string>,
  skipped: string[]
): import("./FileFieldInput").ScanOutcome {
  const labelById = new Map(questions.map((q) => [q.id, q.label]));
  const filled = Object.keys(patch)
    .map((qid) => labelById.get(qid) ?? qid)
    .filter(Boolean);
  if (filled.length === 0 && skipped.length === 0) {
    return { message: "Scan didn't find anything to fill.", filled, skipped };
  }
  const parts: string[] = [];
  if (filled.length > 0) {
    parts.push(`Filled ${filled.join(", ")}`);
  }
  if (skipped.length > 0) {
    parts.push(`skipped ${skipped.join(", ")} (already filled)`);
  }
  return { message: `Scanned — ${parts.join("; ")}.`, filled, skipped };
}

// For each linked_entry question on the form (that isn't already filled),
// try to auto-pick an entry from the target folder by looking for any of
// its answer values in the scan's title / field values. Handy for cases
// like a bank statement PDF referencing "BSB 062-000 / 12345678" — the
// matching Bank Accounts entry gets picked automatically.
async function autoLinkFromScan(
  _index: number,
  scan: FileScanResult,
  questions: PageQuestionRow[],
  existingAnswers: Record<string, string | null>,
  targetUserId: string | undefined,
  setAnswer: (qid: string, val: string) => void
): Promise<void> {
  function norm(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  // Big blob of text from the scan we can search in.
  const haystack =
    norm(scan.title ?? "") +
    "|" +
    scan.fields.map((f) => norm(f.value ?? "")).join("|");
  if (haystack.length === 0) return;

  const linkedQs = questions.filter(
    (q) =>
      q.question_type === "linked_entry" &&
      q.linked_subcategory_id &&
      ((existingAnswers[q.id] ?? "").toString().trim().length === 0)
  );
  for (const q of linkedQs) {
    try {
      const qs = new URLSearchParams({
        labelFields: (q.linked_label_fields ?? []).join(","),
      });
      if (targetUserId) qs.set("targetUserId", targetUserId);
      const res = await fetch(
        `/api/linked-entries/${encodeURIComponent(q.linked_subcategory_id!)}?${qs.toString()}`
      );
      if (!res.ok) continue;
      const body = (await res.json()) as {
        entries: {
          instance_id: string;
          label: string;
          answers: Record<string, string>;
        }[];
      };
      let bestId: string | null = null;
      let bestScore = 0;
      for (const e of body.entries) {
        // Score by number of non-empty answer values that appear in the
        // scan text. Longer matches are worth more (rewards account
        // numbers over single digits).
        let score = 0;
        for (const v of Object.values(e.answers)) {
          const nv = norm(v);
          if (nv.length < 4) continue; // ignore very short values
          if (haystack.includes(nv)) score += nv.length;
        }
        if (score > bestScore) {
          bestScore = score;
          bestId = e.instance_id;
        }
      }
      if (bestId) setAnswer(q.id, bestId);
    } catch {
      /* non-fatal — user can still pick manually */
    }
  }
}

type PageFormProps = {
  group: string;
  questions: PageQuestionRow[];
  initialAnswers: Record<string, string | null>;
  initialInstances?: Array<{
    instance_id: string;
    answers: Record<string, string | null>;
  }> | null;
  /** { question_id → current profile value } for any question with
   *  mirrors_user_attr set on the target user. Empty fields prefill from
   *  this map; edits are diffed against it to prompt "update profile too?". */
  mirroredPrefills?: Record<string, string | null>;
  repeatable?: boolean;
  subcategoryId: string;
  targetUserId?: string;
  showPassportPreview?: boolean;
  pdfHref?: string;
  isAdmin?: boolean;
};

export function PageForm(props: PageFormProps) {
  const notice = FORM_NOTICES[props.subcategoryId];
  return (
    <>
      {notice && (
        <p className="mb-4 rounded-xl border border-tal-line bg-tal-cream-soft px-4 py-3 text-sm text-tal-plum">
          {notice}
        </p>
      )}
      <PageFormBody {...props} />
    </>
  );
}

function PageFormBody(props: PageFormProps) {
  if (props.repeatable) {
    return (
      <RepeaterForm
        group={props.group}
        questions={props.questions}
        initialInstances={props.initialInstances ?? []}
        mirroredPrefills={props.mirroredPrefills ?? {}}
        subcategoryId={props.subcategoryId}
        targetUserId={props.targetUserId}
        pdfHref={props.pdfHref}
        isAdmin={props.isAdmin}
      />
    );
  }
  return <SingleForm {...props} />;
}

function SingleForm({
  group,
  questions,
  initialAnswers,
  mirroredPrefills = {},
  subcategoryId,
  targetUserId,
  showPassportPreview = false,
  pdfHref,
  isAdmin = false,
}: PageFormProps) {
  const router = useRouter();
  // Seed empty mirrored fields from the user-profile mirror so the form
  // opens pre-filled. Existing (non-empty) answers always win — a user's
  // manual override on this form is never clobbered by a stale profile.
  const seededAnswers: Record<string, string | null> = { ...initialAnswers };
  for (const q of questions) {
    if (!q.mirrors_user_attr) continue;
    const own = seededAnswers[q.id];
    const isBlank = own == null || String(own).trim() === "";
    const mirror = mirroredPrefills[q.id];
    if (isBlank && mirror != null && String(mirror).trim() !== "") {
      seededAnswers[q.id] = mirror;
    }
  }
  const [answers, setAnswers] = useState<Record<string, string | null>>(
    seededAnswers
  );
  // Latest answers for event handlers (AI Data Capture) set up once.
  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  // Track which questions were mirror-prefilled at load time so we can show
  // the "auto-filled from your profile" hint under those specific fields.
  const [prefilledFromMirror, setPrefilledFromMirror] = useState<Set<string>>(
    () => {
      const s = new Set<string>();
      for (const q of questions) {
        if (!q.mirrors_user_attr) continue;
        const own = initialAnswers[q.id];
        const isBlank = own == null || String(own).trim() === "";
        const mirror = mirroredPrefills[q.id];
        if (isBlank && mirror != null && String(mirror).trim() !== "") {
          s.add(q.id);
        }
      }
      return s;
    }
  );
  // After save, if any mirrored field's saved value differs from the current
  // profile value, we hold the diff here and pop a "Update your profile?"
  // dialog. User picks Yes → we PATCH /api/user/me. No → we drop it.
  const [profileSyncPrompt, setProfileSyncPrompt] = useState<Array<{
    questionId: string;
    label: string;
    attr: string;
    currentProfile: string | null;
    newValue: string;
  }> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // After a save (or a click on a name in the "still empty" box), outline the
  // required fields that are still empty, with a note at each one. Saving
  // isn't blocked — an incomplete folder just doesn't show as complete.
  const [showMissing, setShowMissing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // When set, skip the "what to do" modal and run this intent directly.
  // Cleared once the intent starts running; used by the Scan shortcut button.
  const [autoIntent, setAutoIntent] = useState<UploadIntent | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [busyIntent, setBusyIntent] = useState<UploadIntent | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  // Pristine snapshot = the answers as they render on first mount, INCLUDING
  // mirror-prefills from the user's profile. Comparing against raw
  // initialAnswers would show every mirror-prefilled field as "dirty" the
  // instant the page loads, popping an unsaved-changes dialog on nav.
  const [pristineSnapshot, setPristineSnapshot] = useState<string>(() =>
    JSON.stringify(seededAnswers)
  );
  const isDirty = JSON.stringify(answers) !== pristineSnapshot;
  useUnsavedChangesGuard(isDirty);
  const singleFormConsent = useAiConsent();
  const [aiFilledCount, setAiFilledCount] = useState<number | null>(null);
  // AI Data Capture from the Documents list: fill empty fields from the
  // document (and attach it to the form's document field if that's empty).
  useEffect(() => {
    function onScan(e: Event) {
      const d = (e as CustomEvent<ScanIntoFormDetail>).detail;
      if (!d || d.subcategoryId !== subcategoryId) return;
      const { patch } = scanResultToAnswersPatch(questions, d.scan, answersRef.current);
      for (const [qid, val] of Object.entries(patch)) set(qid, val);
      const docQ = questions.find((q) => q.question_type === "file");
      if (docQ && !answersRef.current[docQ.id]) set(docQ.id, d.fileId);
      const portraitQ = questions.find((q) => q.question_type === "image");
      if (portraitQ && d.scan.portraitFileId) set(portraitQ.id, d.scan.portraitFileId);
      setAiFilledCount(Object.keys(patch).length);
      scrollToForm();
    }
    window.addEventListener(SCAN_INTO_FORM_EVENT, onScan);
    return () => window.removeEventListener(SCAN_INTO_FORM_EVENT, onScan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subcategoryId, questions]);

  useEffect(() => {
    // Re-seed when `initialAnswers` prop identity changes (e.g. switching
    // between family members). Apply mirror prefills again so newly-blank
    // fields on the new user get their profile values.
    const reseed: Record<string, string | null> = { ...initialAnswers };
    const nextPrefilled = new Set<string>();
    for (const q of questions) {
      if (!q.mirrors_user_attr) continue;
      const own = reseed[q.id];
      const isBlank = own == null || String(own).trim() === "";
      const mirror = mirroredPrefills[q.id];
      if (isBlank && mirror != null && String(mirror).trim() !== "") {
        reseed[q.id] = mirror;
        nextPrefilled.add(q.id);
      }
    }
    setAnswers(reseed);
    setPrefilledFromMirror(nextPrefilled);
    // Snapshot the mirror-prefilled version so freshly-seeded fields
    // aren't counted as user edits (matches the useState initializer at
    // mount). Comparing to raw initialAnswers here caused a phantom
    // "unsaved changes" dialog to appear on nav even when the user
    // hadn't touched the form.
    setPristineSnapshot(JSON.stringify(reseed));
    setSaved(false);
    // Dependencies intentionally exclude `questions`/`mirroredPrefills` —
    // they don't change per prop cycle in practice and adding them would
    // re-run this on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAnswers]);

  // When Scan button was used, auto-run the AI intent instead of showing the
  // three-way modal. autoRunning stays true through the whole intent so the
  // modal never flashes visible.
  useEffect(() => {
    if (!pendingFile || !autoIntent) return;
    const intent = autoIntent;
    setAutoIntent(null);
    setAutoRunning(true);
    void runIntent(intent).finally(() => setAutoRunning(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFile, autoIntent]);

  const portraitQuestion = questions.find((q) => q.question_type === "image");
  // If the form already has a `file` question of its own, that's the
  // single upload path (matches the Investments, Shares & Deeds pattern:
  // one button that uploads + reads with AI, sitting on the field itself).
  // Hide the redundant header "Scan" / "Attach" pair in that case so the
  // page has exactly one upload path.
  const hasDocumentField = questions.some((q) => q.question_type === "file");
  const pendingIsImage = pendingFile ? isImageFile(pendingFile) : false;

  function set(qid: string, value: string | null) {
    setSaved(false);
    setAnswers((prev) => ({ ...prev, [qid]: value }));
    // Once the user touches a mirror-prefilled field, drop the "auto-filled"
    // hint — it's now their edit, not a suggestion.
    if (prefilledFromMirror.has(qid)) {
      setPrefilledFromMirror((prev) => {
        const next = new Set(prev);
        next.delete(qid);
        return next;
      });
    }
  }

  async function saveAsDocument(file: File) {
    const form = new FormData();
    form.append("file", file);
    form.append("subcategoryId", subcategoryId);
    const res = await fetch("/api/files", { method: "POST", body: form });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.error ?? "upload_failed");
    }
    router.refresh();
  }

  async function useAsPortrait(file: File) {
    if (!portraitQuestion) throw new Error("no_portrait_field");
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/files", { method: "POST", body: form });
    if (!res.ok) throw new Error("upload_failed");
    const body = (await res.json()) as { file: { id: string } };
    set(portraitQuestion.id, body.file.id);
  }

  // "Read with AI" on forms without their own document field. Uses the same
  // reader as the document field upload (/api/scan-document), so every form
  // is filled the same way.
  async function readWithAI(file: File) {
    const ok = await singleFormConsent.requestConsent("read-form-image");
    if (!ok) throw new Error("cancelled");
    const form = new FormData();
    form.append("file", file);
    form.append("subcategoryId", subcategoryId);
    if (targetUserId) form.append("targetUserId", targetUserId);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90_000);
    let res: Response;
    try {
      res = await fetch("/api/scan-document", {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
    } catch (e) {
      if (controller.signal.aborted) {
        throw new Error(
          "AI took too long to respond (90s). Try a smaller / clearer photo."
        );
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }
    if (res.status === 503) {
      throw new Error("AI is not configured on this server.");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
    }
    const scanned = (await res.json()) as { scan?: FileScanResult };
    const { patch } = scanned.scan
      ? scanResultToAnswersPatch(questions, scanned.scan, answers)
      : { patch: {} as Record<string, string> };
    const body = { answers: patch };
    const count = Object.keys(body.answers).length;
    if (count === 0) {
      throw new Error(
        "AI didn't find anything readable in the image. Try a clearer photo."
      );
    }
    setAnswers((prev) => ({ ...prev, ...body.answers }));
    setSaved(false);
    setAiFilledCount(count);
    // Keep the photo / PDF itself in the folder's Documents too, like every
    // other upload. No page refresh here — that would reset the answers the
    // AI just filled in before they're saved. Non-fatal if it fails.
    try {
      const keep = new FormData();
      keep.append("file", file);
      keep.append("subcategoryId", subcategoryId);
      keep.append("allowDuplicate", "1");
      if (targetUserId) keep.append("targetUserId", targetUserId);
      await fetch("/api/files", { method: "POST", body: keep });
    } catch {
      /* the scan still worked */
    }
  }

  const [modalError, setModalError] = useState<string | null>(null);

  async function runIntent(intent: UploadIntent) {
    if (!pendingFile) return;
    setError(null);
    setModalError(null);
    setBusyIntent(intent);
    try {
      if (intent === "ai") await readWithAI(pendingFile);
      else if (intent === "document") await saveAsDocument(pendingFile);
      else if (intent === "portrait") await useAsPortrait(pendingFile);
      setPendingFile(null);
    } catch (e) {
      setModalError(e instanceof Error ? e.message : String(intent) + "_failed");
    } finally {
      setBusyIntent(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setShowMissing(true);
    setSaving(true);
    try {
      const res = await fetch(`/api/page-form/${encodeURIComponent(group)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers, targetUserId, subcategoryId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? "save_failed");
      }
      setPristineSnapshot(JSON.stringify(answers));
      setSaved(true);

      // After a successful save, look for mirrored fields whose value now
      // differs from what the profile currently holds — and prompt the user
      // "Update your profile too?" so the source-of-truth stays in sync.
      const diffs: Array<{
        questionId: string;
        label: string;
        attr: string;
        currentProfile: string | null;
        newValue: string;
      }> = [];
      for (const q of questions) {
        if (!q.mirrors_user_attr) continue;
        const saved = answers[q.id];
        if (saved == null || String(saved).trim() === "") continue;
        const currentProfile = mirroredPrefills[q.id] ?? null;
        if (String(saved) === String(currentProfile ?? "")) continue;
        diffs.push({
          questionId: q.id,
          label: q.label,
          attr: q.mirrors_user_attr,
          currentProfile,
          newValue: String(saved),
        });
      }
      if (diffs.length > 0) {
        setProfileSyncPrompt(diffs);
      } else {
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "save_failed");
    } finally {
      setSaving(false);
    }
  }

  async function applyProfileSync(accept: boolean) {
    if (!accept || !profileSyncPrompt) {
      setProfileSyncPrompt(null);
      router.refresh();
      return;
    }
    const patch: Record<string, string> = {};
    for (const d of profileSyncPrompt) {
      patch[d.attr] = d.newValue;
    }
    try {
      await fetch("/api/user/me/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
    } catch {
      // Non-fatal — form data already saved. If the profile sync fails the
      // user can update via the Family Members dialog directly.
    }
    setProfileSyncPrompt(null);
    router.refresh();
  }

  return (
    <>
      <div className="flex items-center justify-end gap-2 mb-4">
        {targetUserId && (
          <ShareButton
            subcategoryId={subcategoryId}
            itemKind="user_form"
            itemId={targetUserId}
            itemLabel={subcategoryId}
          />
        )}
        {showPassportPreview && (
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum hover:bg-tal-cream-soft flex items-center gap-1.5"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="12" cy="11" r="3" stroke="currentColor" strokeWidth="1.5" />
              <path d="M6 17c1.5-2 4-3 6-3s4.5 1 6 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            Preview
          </button>
        )}
        {pdfHref && (
          <PdfActions
            downloadUrl={CERTIFICATE_PDF_FOLDERS.has(subcategoryId) ? undefined : folderPdfUrl(subcategoryId, targetUserId)}
            downloadHref={CERTIFICATE_PDF_FOLDERS.has(subcategoryId) ? pdfHref : undefined}
            shareUrl="/api/export/folder-pdf/email"
            shareBody={{ subcategoryId, targetUserId }}
            shareLabel="A PDF of this form, made by The Adulting Life"
            what="this form"
            offerDocuments={questions.some((q) => q.question_type === "file" || q.question_type === "image")}
          />
        )}
        {!hasDocumentField && (
          <>
            <button
              type="button"
              onClick={() => {
                setAutoIntent("ai");
                scanRef.current?.click();
              }}
              disabled={autoRunning || busyIntent === "ai"}
              className="h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum hover:bg-tal-cream-soft flex items-center gap-1.5 disabled:opacity-60"
              title="Take a photo or pick an image — AI will read the details and fill the fields below for you."
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M4 8h3l2-3h6l2 3h3v11H4V8Z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="13" r="3.5" stroke="currentColor" strokeWidth="1.6" />
              </svg>
              {autoRunning || busyIntent === "ai" ? "Reading…" : "Scan & auto-fill"}
            </button>
            <input
              ref={scanRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setPendingFile(f);
                else setAutoIntent(null);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="h-9 px-3 rounded-xl bg-black text-white text-sm font-medium"
              title="Attach a PDF or image — no AI, no auto-fill. Fields below stay for you to type in."
            >
              Attach file
            </button>
          </>
        )}
        <input
          ref={uploadRef}
          type="file"
          accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setPendingFile(f);
            e.target.value = "";
          }}
        />
      </div>

      {aiFilledCount != null && (
        <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3">
          <div className="text-sm font-medium text-violet-900">
            AI filled {aiFilledCount} field{aiFilledCount === 1 ? "" : "s"} —
            please review before saving.
          </div>
          <AiDisclaimer variant="inline" className="mt-1.5" />
        </div>
      )}

      {(() => {
        // Live check: which required *visible* fields are still empty?
        // Non-blocking — the folder can be saved partial; this is a nudge so
        // users can see what's stopping the matrix from turning green.
        const missing = questions.filter(
          (q) =>
            q.required &&
            isVisible(q, answers) &&
            (answers[q.id] === null ||
              answers[q.id] === undefined ||
              String(answers[q.id]).trim() === "")
        );
        if (missing.length === 0) return null;
        return (
          <div
            role="status"
            className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3"
          >
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="shrink-0 text-amber-600 mt-0.5"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 3 2 20h20L12 3Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M12 10v4"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                  <circle cx="12" cy="17" r="1.1" fill="currentColor" />
                </svg>
              </span>
              <div className="min-w-0">
                <div className="text-sm font-medium text-amber-900">
                  {missing.length} required field
                  {missing.length === 1 ? "" : "s"} still empty
                </div>
                <div className="text-xs text-amber-800 mt-0.5">
                  You can save now and finish later, but this folder won&apos;t
                  show as complete until every required field is filled.
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {missing.map((q) => (
                    <li key={q.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMissing(true);
                          goToField(q.id);
                        }}
                        title="Go to this field"
                        className="inline-block text-[11px] px-2 py-0.5 rounded-full bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 underline-offset-2 hover:underline"
                      >
                        {q.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        );
      })()}

      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-12 gap-4">
          {layoutFields(questions.filter((q) => isVisible(q, answers))).map(({ q, cls }) => {
            const isMirrorPrefilled = prefilledFromMirror.has(q.id);
            const flagMissing = showMissing && isEmptyRequired(q, answers[q.id]);
            return (
              <div
                key={q.id}
                id={fieldDomId(q.id)}
                className={cls + (flagMissing ? " rounded-xl border-2 border-amber-400 bg-amber-50/60 p-2 -m-2" : "")}
              >
                <label className="block text-xs uppercase tracking-wider text-tal-plum-soft mb-1">
                  {q.label}
                  {q.required && <span className="text-red-500">*</span>}
                </label>
                <QuestionInput
                  question={q}
                  value={answers[q.id] ?? ""}
                  onChange={(v) => set(q.id, v)}
                  prefilled={isMirrorPrefilled}
                  subcategoryId={subcategoryId}
                  targetUserId={targetUserId}
                  instanceId="default"
                  onScanned={(scan) => {
                    const { patch, skipped } = scanResultToAnswersPatch(
                      questions,
                      scan,
                      answers
                    );
                    for (const [qid, val] of Object.entries(patch)) {
                      set(qid, val);
                    }
                    // Portrait cropped from the passport / licence scan.
                    if (scan.portraitFileId && portraitQuestion) {
                      set(portraitQuestion.id, scan.portraitFileId);
                    }
                    return summariseScanOutcome(questions, patch, skipped);
                  }}
                />
                {isMirrorPrefilled && (
                  <div className="text-xs text-tal-plum-soft mt-1 flex items-center gap-1">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
                      <path d="M12 9v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      <circle cx="12" cy="16.5" r="1" fill="currentColor" />
                    </svg>
                    Auto-filled from your profile · edit if wrong
                  </div>
                )}
                {q.hint && (
                  <div className="text-xs text-tal-plum-soft mt-1">{q.hint}</div>
                )}
                {flagMissing && (
                  <div role="status" className="mt-1.5 text-sm font-medium text-amber-900">
                    Required — fill this in so the folder shows as complete.
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {error && (
          <div className="mt-4 p-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="h-11 px-5 rounded-xl bg-black text-white font-medium disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          {saved && (
            <span className="text-sm text-green-700">Saved.</span>
          )}
          {isAdmin && (
            <a
              href={`/admin/folder-forms/${encodeURIComponent(subcategoryId)}`}
              className="ml-auto h-11 px-4 rounded-xl border border-tal-line text-tal-plum hover:bg-tal-cream-soft flex items-center gap-1.5 text-sm"
            >
              <EditFormIcon />
              Edit form
            </a>
          )}
        </div>
      </form>

      {showPassportPreview && previewOpen && (
        <PassportPreview
          answers={answers}
          onClose={() => setPreviewOpen(false)}
        />
      )}

      {pendingFile && !autoRunning && !autoIntent && (
        <UploadChoiceModal
          filename={pendingFile.name}
          canUseAsPortrait={Boolean(portraitQuestion) && pendingIsImage}
          canReadWithAI={pendingIsImage}
          busyIntent={busyIntent}
          errorMessage={modalError}
          onChoose={runIntent}
          onCancel={() => {
            if (busyIntent) return;
            setPendingFile(null);
            setModalError(null);
          }}
        />
      )}
      {singleFormConsent.pendingKind && (
        <AiConsentGate
          kind={singleFormConsent.pendingKind}
          onGranted={singleFormConsent.onGranted}
          onCancel={singleFormConsent.onCancel}
        />
      )}
      {profileSyncPrompt && profileSyncPrompt.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-sync-title"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <header className="px-5 py-4 border-b border-tal-line bg-tal-cream-soft">
              <h2
                id="profile-sync-title"
                className="font-display text-lg text-tal-plum leading-tight"
              >
                Update your profile too?
              </h2>
              <p className="text-xs text-tal-plum-soft mt-1">
                Some values you just saved differ from your profile.
                Update your profile so other forms auto-fill with the new
                value, or keep this form&apos;s value on its own.
              </p>
            </header>
            <div className="px-5 py-4 max-h-[60vh] overflow-y-auto">
              <ul className="space-y-3">
                {profileSyncPrompt.map((d) => (
                  <li
                    key={d.questionId}
                    className="rounded-xl border border-tal-line bg-tal-cream-soft/40 p-3 text-sm"
                  >
                    <div className="text-xs uppercase tracking-wider text-tal-plum-soft">
                      {d.label}
                    </div>
                    <div className="mt-1 text-tal-plum-soft">
                      <span className="line-through">
                        {d.currentProfile || (
                          <span className="italic">(empty)</span>
                        )}
                      </span>
                      <span className="mx-2" aria-hidden>
                        →
                      </span>
                      <span className="text-tal-plum font-medium">
                        {d.newValue}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <footer className="px-5 py-3 border-t border-tal-line bg-white flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => applyProfileSync(false)}
                className="h-10 px-4 rounded-lg border border-tal-line text-sm text-tal-plum hover:bg-tal-cream-soft"
              >
                Keep separate
              </button>
              <button
                type="button"
                onClick={() => applyProfileSync(true)}
                className="h-10 px-4 rounded-lg bg-black text-white text-sm font-medium"
              >
                Update my profile
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

function UploadChoiceModal({
  filename,
  canUseAsPortrait,
  canReadWithAI,
  busyIntent,
  errorMessage,
  onChoose,
  onCancel,
}: {
  filename: string;
  canUseAsPortrait: boolean;
  canReadWithAI: boolean;
  busyIntent: UploadIntent | null;
  errorMessage: string | null;
  onChoose: (intent: UploadIntent) => void;
  onCancel: () => void;
}) {
  const busy = busyIntent !== null;
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("button")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, [busy, onCancel]);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-choice-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id="upload-choice-title"
          className="font-display text-lg text-tal-plum mb-1"
        >
          What would you like to do with this file?
        </h3>
        <div className="text-xs text-tal-plum-soft mb-5 truncate">
          {filename}
        </div>

        <div className="space-y-2">
          {canReadWithAI && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onChoose("ai")}
              className="w-full text-left rounded-xl border border-tal-line bg-white p-4 hover:bg-tal-cream-soft disabled:opacity-60"
            >
              <div className="font-medium text-tal-plum">
                {busyIntent === "ai" ? "Reading…" : "Read it with AI"}
              </div>
              <div className="text-xs text-tal-plum-soft mt-0.5">
                Fill in the form fields from the document automatically.
              </div>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onChoose("document")}
            className="w-full text-left rounded-xl border border-tal-line bg-white p-4 hover:bg-tal-cream-soft disabled:opacity-60"
          >
            <div className="font-medium text-tal-plum">
              {busyIntent === "document" ? "Uploading…" : "Save as a document"}
            </div>
            <div className="text-xs text-tal-plum-soft mt-0.5">
              Store it in this folder to download later.
            </div>
          </button>
          {canUseAsPortrait && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onChoose("portrait")}
              className="w-full text-left rounded-xl border border-tal-line bg-white p-4 hover:bg-tal-cream-soft disabled:opacity-60"
            >
              <div className="font-medium text-tal-plum">
                {busyIntent === "portrait"
                  ? "Uploading…"
                  : "Use as portrait photo"}
              </div>
              <div className="text-xs text-tal-plum-soft mt-0.5">
                Attach it to the portrait field on this form.
              </div>
            </button>
          )}
        </div>

        {errorMessage && (
          <div className="mt-4 p-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl">
            {errorMessage}
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 px-3 rounded-xl text-sm text-tal-plum hover:bg-tal-cream-soft disabled:opacity-60"
          >
            {errorMessage ? "Close" : "Cancel"}
          </button>
        </div>
      </div>
    </div>
  );
}

function QuestionInput({
  question,
  value,
  onChange,
  prefilled = false,
  subcategoryId,
  targetUserId,
  onScanned,
  instanceId,
}: {
  question: PageQuestionRow;
  value: string;
  onChange: (v: string) => void;
  /** True while this value came from the user's profile mirror and hasn't
   *  been touched by the user yet. Styles the field so it's visually
   *  distinguishable from a value the user typed themselves. */
  prefilled?: boolean;
  /** Needed only for `file` question type — passed to the upload endpoint
   *  so file_objects.subcategory_id is populated. */
  subcategoryId?: string;
  /** Ditto — passes through so a parent uploading on a child's behalf
   *  routes the file to the child's account. */
  targetUserId?: string;
  /** Only used by the `file` type. When provided, the file upload also
   *  triggers /api/scan-document and the extracted values are handed back
   *  so the parent form can prefill sibling questions. */
  onScanned?: (
    result: import("./FileFieldInput").FileScanResult
  ) => string | import("./FileFieldInput").ScanOutcome | void;
  /** Only used by the `file` type. Passed to file_objects.instance_id so
   *  the file belongs to this specific repeater entry. */
  instanceId?: string;
}) {
  // Prefilled fields use cream tint + italic + softer text — matches the
  // browser-autofill convention ("this is a suggestion, tap to confirm").
  const base =
    "w-full h-11 rounded-xl border border-tal-line px-3 text-sm transition-colors " +
    (prefilled
      ? "bg-tal-cream italic text-tal-plum/85"
      : "bg-white");

  switch (question.question_type) {
    case "textarea":
      return (
        <SmartTextarea
          value={value}
          onChange={onChange}
          placeholder={question.placeholder ?? ""}
          rows={3}
          ariaLabel={question.label}
        />
      );
    case "int":
    case "number":
      return (
        <input
          type="number"
          step={question.question_type === "int" ? 1 : "any"}
          value={value}
          placeholder={question.placeholder ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        />
      );
    case "date":
      return (
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        />
      );
    case "datetime":
      return (
        <input
          type="datetime-local"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        />
      );
    case "dropdown":
      return (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        >
          <option value="">—</option>
          {(question.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "image":
      return <ImagePreview fileId={value} />;
    case "file":
      return (
        <FileFieldInput
          value={value}
          onChange={onChange}
          subcategoryId={subcategoryId ?? ""}
          targetUserId={targetUserId}
          instanceId={instanceId}
          ariaLabel={question.label}
          onScanned={onScanned}
        />
      );
    case "linked_entry":
      return (
        <LinkedEntryInput
          value={value}
          onChange={onChange}
          linkedSubcategoryId={question.linked_subcategory_id ?? ""}
          linkedLabelFields={question.linked_label_fields ?? []}
          targetUserId={targetUserId}
          ariaLabel={question.label}
        />
      );
    case "transactions_json":
      return <TransactionsTable value={value} />;
    case "address":
      return (
        <AddressInput
          value={value}
          onChange={onChange}
          placeholder={question.placeholder ?? undefined}
          ariaLabel={question.label}
        />
      );
    case "text":
    default:
      return (
        <input
          type="text"
          value={value}
          placeholder={question.placeholder ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className={base}
        />
      );
  }
}

type InstanceState = {
  instance_id: string;
  answers: Record<string, string | null>;
  saving: boolean;
  saved: boolean;
  error: string | null;
  isNew: boolean;
  /** Set once the entry has been saved: required fields still empty are
   *  outlined with a note (saving isn't blocked). */
  showMissing?: boolean;
  /** Fields the AI scan returned that don't map to any existing question.
   *  Shown to admins as "add these fields to the form" proposals. Cleared
   *  when the entry is saved or the admin dismisses them. */
  unmatched?: { label: string; type: "text" | "date" | "number"; value: string }[];
};

// "AI Data Capture" in the folder's Documents list hands what it read to the
// form on the same page (instead of the old records screen), via this event.
export const SCAN_INTO_FORM_EVENT = "tal:scan-into-form";
export interface ScanIntoFormDetail {
  subcategoryId: string;
  fileId: string;
  filename: string;
  scan: FileScanResult;
}
function scrollToForm() {
  document.getElementById("folder-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Folders whose entries can hold several photos (e.g. scene photos for each
// accident), shown as an "Add photos" area on each entry.
const ENTRY_PHOTOS: Record<string, { label: string; hint: string }> = {
  "personal.accident_information": {
    label: "Photos of the scene",
    hint: "Only when it's safe. Vehicles and number plates, the damage, the road, signs and the other driver's licence and insurance.",
  },
};

// Folders with their own certificate-style PDF (watermarked "UNOFFICIAL
// RECORD"); every other form downloads the branded PDF.
const CERTIFICATE_PDF_FOLDERS = new Set(["personal.passport_travel", "personal.birth_certificates"]);

// Folders with their own document field where one document can still list
// several entries (several attorneys, accounts, doctors or holdings).
const LIST_IMPORT_FOLDERS = new Set([
  "personal.power_of_attorney",
  "admin.bank_accounts_advisers",
  "health.medical_advisers",
  "admin.investments_deeds",
  // An enrolment history can list every school attended.
  "education.primary_details",
  "education.secondary_details",
  "education.tertiary_details",
]);

function RepeaterForm({
  group,
  questions,
  initialInstances,
  mirroredPrefills,
  subcategoryId,
  targetUserId,
  pdfHref,
  isAdmin = false,
}: {
  group: string;
  questions: PageQuestionRow[];
  initialInstances: Array<{
    instance_id: string;
    answers: Record<string, string | null>;
  }>;
  mirroredPrefills: Record<string, string | null>;
  subcategoryId: string;
  targetUserId?: string;
  pdfHref?: string;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  // A ".title" question (e.g. "Accident name") names each entry's heading.
  const titleQuestion = questions.find((q) => q.id.endsWith(".title") && q.question_type === "text");
  // "Upload or scan a list" only where one document really lists several
  // entries. On folders where each entry is its own document (a directive,
  // a résumé, a report) it would split one document into several entries —
  // those use each entry's document field instead.
  const offerListImport =
    !questions.some((q) => q.question_type === "file") ||
    LIST_IMPORT_FOLDERS.has(subcategoryId ?? "");

  // Blank template for a brand-new entry. Fields with mirrors_user_attr
  // set are pre-filled from the current user profile so common details
  // (name, address, DOB, phone, email) don't have to be retyped for
  // every new entry.
  function blankAnswers(): Record<string, string | null> {
    const a: Record<string, string | null> = {};
    for (const q of questions) {
      const mirror = q.mirrors_user_attr ? mirroredPrefills[q.id] : null;
      a[q.id] =
        mirror != null && String(mirror).trim() !== "" ? mirror : null;
    }
    return a;
  }

  // For existing (already-saved) instances, fill in only the *blank*
  // mirrored fields — never clobber a value the user explicitly typed
  // in a prior session. Mirrors what SingleForm does at load time.
  function fillMirroredBlanks(
    answers: Record<string, string | null>
  ): Record<string, string | null> {
    const next = { ...answers };
    for (const q of questions) {
      if (!q.mirrors_user_attr) continue;
      const own = next[q.id];
      if (own != null && String(own).trim() !== "") continue;
      const mirror = mirroredPrefills[q.id];
      if (mirror != null && String(mirror).trim() !== "") {
        next[q.id] = mirror;
      }
    }
    return next;
  }

  // Seed once from initialInstances. Intentionally NOT synced afterwards:
  // re-hydrating from a server refresh would wipe unsaved edits typed into
  // other cards while one card was being saved.
  const [instances, setInstances] = useState<InstanceState[]>(() =>
    initialInstances.map((i) => ({
      instance_id: i.instance_id,
      answers: fillMirroredBlanks(i.answers),
      saving: false,
      saved: false,
      error: null,
      isNew: false,
    }))
  );

  // Include mirror-prefilled values in the pristine snapshot so seeding
  // an empty field from the profile doesn't count as a user edit and
  // trigger the "unsaved changes" guard on navigation.
  const [pristineMap, setPristineMap] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      initialInstances.map((i) => [
        i.instance_id,
        JSON.stringify(fillMirroredBlanks(i.answers)),
      ])
    )
  );
  const isDirty = instances.some((inst) => {
    if (inst.isNew) return true;
    const p = pristineMap[inst.instance_id];
    return p == null ? true : JSON.stringify(inst.answers) !== p;
  });
  useUnsavedChangesGuard(isDirty);

  // AI Data Capture from the Documents list: add a new (unsaved) entry
  // filled from the document, with the document attached to it.
  useEffect(() => {
    function onScan(e: Event) {
      const d = (e as CustomEvent<ScanIntoFormDetail>).detail;
      if (!d || d.subcategoryId !== subcategoryId) return;
      const base = blankAnswers();
      const { patch } = scanResultToAnswersPatch(questions, d.scan, base);
      const docQ = questions.find((q) => q.question_type === "file");
      const portraitQ = questions.find((q) => q.question_type === "image");
      const answers = {
        ...base,
        ...patch,
        ...(docQ ? { [docQ.id]: d.fileId } : {}),
        ...(portraitQ && d.scan.portraitFileId ? { [portraitQ.id]: d.scan.portraitFileId } : {}),
      };
      setInstances((prev) => {
        const ids = prev.map((i) => Number(i.instance_id)).filter((n) => Number.isFinite(n));
        const id = String((ids.length ? Math.max(...ids) : 0) + 1);
        return [...prev, { instance_id: id, answers, saving: false, saved: false, error: null, isNew: true }];
      });
      setTimeout(() => {
        const entries = document.querySelectorAll("#folder-form [data-entry]");
        (entries[entries.length - 1] as HTMLElement | undefined)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    }
    window.addEventListener(SCAN_INTO_FORM_EVENT, onScan);
    return () => window.removeEventListener(SCAN_INTO_FORM_EVENT, onScan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subcategoryId, questions]);

  // A tool on the page (e.g. the loan calculator) starting a pre-filled entry.
  useEffect(() => {
    function onNewEntry(e: Event) {
      const d = (e as CustomEvent<NewEntryDetail>).detail;
      if (!d || d.subcategoryId !== subcategoryId) return;
      const known = new Set(questions.map((q) => q.id));
      const answers = { ...blankAnswers(), ...Object.fromEntries(Object.entries(d.answers).filter(([k]) => known.has(k))) };
      setInstances((prev) => {
        const ids = prev.map((i) => Number(i.instance_id)).filter((n) => Number.isFinite(n));
        const id = String((ids.length ? Math.max(...ids) : 0) + 1);
        return [...prev, { instance_id: id, answers, saving: false, saved: false, error: null, isNew: true }];
      });
      setTimeout(() => {
        const entries = document.querySelectorAll("#folder-form [data-entry]");
        (entries[entries.length - 1] as HTMLElement | undefined)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    }
    window.addEventListener(NEW_ENTRY_EVENT, onNewEntry);
    return () => window.removeEventListener(NEW_ENTRY_EVENT, onNewEntry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subcategoryId, questions]);

  function nextInstanceId(): string {
    const existing = instances
      .map((i) => Number(i.instance_id))
      .filter((n) => Number.isFinite(n));
    const max = existing.length ? Math.max(...existing) : 0;
    return String(max + 1);
  }

  function addInstance() {
    setInstances((prev) => [
      ...prev,
      {
        instance_id: nextInstanceId(),
        answers: blankAnswers(),
        saving: false,
        saved: false,
        error: null,
        isNew: true,
      },
    ]);
  }

  function updateAnswer(index: number, qid: string, value: string | null) {
    setInstances((prev) =>
      prev.map((inst, i) =>
        i === index
          ? {
              ...inst,
              answers: { ...inst.answers, [qid]: value },
              saved: false,
            }
          : inst
      )
    );
  }

  // Import a list: AI reads a photo/PDF that lists several items (e.g. a
  // pharmacy medication list) and each item becomes a new unsaved entry for
  // the user to check, then save.
  const importConsent = useAiConsent();
  const importRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  // An AI-drafted entry was just added; it still needs the person to Save it.
  const [coachAdded, setCoachAdded] = useState(false);
  const [savingAll, setSavingAll] = useState(false);

  async function importList(file: File) {
    setImportError(null);
    setImportedCount(null);
    const ok = await importConsent.requestConsent("scan-document");
    if (!ok) return;
    setImporting(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90_000);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("group", group);
      if (targetUserId) form.append("targetUserId", targetUserId);
      const res = await fetch("/api/page-form/import-list", {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };
        throw new Error(body.message ?? body.error ?? `HTTP ${res.status}`);
      }
      const body = (await res.json()) as { entries: Record<string, string>[] };
      if (body.entries.length === 0) {
        throw new Error(
          "AI didn't find a list in that file. Try a clearer photo or PDF."
        );
      }
      setInstances((prev) => {
        const ids = prev
          .map((i) => Number(i.instance_id))
          .filter((n) => Number.isFinite(n));
        let next = ids.length ? Math.max(...ids) : 0;
        return [
          ...prev,
          ...body.entries.map((entry) => ({
            instance_id: String(++next),
            answers: { ...blankAnswers(), ...entry },
            saving: false,
            saved: false,
            error: null,
            isNew: true,
          })),
        ];
      });
      setImportedCount(body.entries.length);
      // The file was kept in the folder's Documents — show it there.
      router.refresh();
    } catch (e) {
      setImportError(
        controller.signal.aborted
          ? "AI took too long to respond (90s). Try a smaller / clearer file."
          : e instanceof Error
            ? e.message
            : "import_failed"
      );
    } finally {
      clearTimeout(timeoutId);
      setImporting(false);
    }
  }

  const unsavedNewCount = instances.filter((i) => i.isNew).length;

  async function saveAllNew() {
    setSavingAll(true);
    try {
      for (let i = 0; i < instances.length; i++) {
        if (instances[i].isNew) await saveInstance(i);
      }
      setImportedCount(null);
    } finally {
      setSavingAll(false);
    }
  }

  async function saveInstance(index: number) {
    const inst = instances[index];
    if (!inst) return;
    setInstances((prev) =>
      prev.map((it, i) =>
        i === index ? { ...it, saving: true, error: null, saved: false, showMissing: true } : it
      )
    );
    try {
      const res = await fetch(`/api/page-form/${encodeURIComponent(group)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          answers: inst.answers,
          targetUserId,
          instanceId: inst.instance_id,
          subcategoryId,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? "save_failed");
      }
      setPristineMap((prev) => ({
        ...prev,
        [inst.instance_id]: JSON.stringify(inst.answers),
      }));
      setInstances((prev) =>
        prev.map((it, i) =>
          i === index
            ? { ...it, saving: false, saved: true, isNew: false }
            : it
        )
      );
    } catch (e) {
      setInstances((prev) =>
        prev.map((it, i) =>
          i === index
            ? {
                ...it,
                saving: false,
                error: e instanceof Error ? e.message : "save_failed",
              }
            : it
        )
      );
    }
  }

  // Archive / reactivate a single entry by stamping (or clearing) the
  // archive date field, then saving that instance. Atomic — we compute the
  // next answers up front rather than relying on updateAnswer's async
  // state flush, so the POST body always matches what we intend to persist.
  async function archiveInstance(index: number, mode: "archive" | "reactivate") {
    if (!archive) return;
    const inst = instances[index];
    if (!inst) return;
    const cfg = archive.actions;
    if (!cfg) return;
    const confirmMsg = mode === "archive" ? cfg.archiveConfirm : cfg.reactivateConfirm;
    if (!(await confirmDialog(confirmMsg, { confirmLabel: mode === "archive" ? "Archive" : "Reactivate", danger: false }))) return;
    const nextValue = mode === "archive" ? todayAsDateInput() : null;
    const nextAnswers = { ...inst.answers, [archive.dateFieldId]: nextValue };

    setInstances((prev) =>
      prev.map((it, i) =>
        i === index
          ? { ...it, answers: nextAnswers, saving: true, error: null, saved: false }
          : it
      )
    );
    try {
      const res = await fetch(`/api/page-form/${encodeURIComponent(group)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          answers: nextAnswers,
          targetUserId,
          instanceId: inst.instance_id,
          subcategoryId,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string })?.error ?? "save_failed");
      }
      setPristineMap((prev) => ({
        ...prev,
        [inst.instance_id]: JSON.stringify(nextAnswers),
      }));
      setInstances((prev) =>
        prev.map((it, i) =>
          i === index
            ? { ...it, saving: false, saved: true, isNew: false }
            : it
        )
      );
    } catch (e) {
      setInstances((prev) =>
        prev.map((it, i) =>
          i === index
            ? {
                ...it,
                saving: false,
                error: e instanceof Error ? e.message : "save_failed",
              }
            : it
        )
      );
    }
  }

  // Add AI-proposed fields to the folder form and stash their values on
  // the current entry. Admin-only. `selection` is the subset of the entry's
  // unmatched array that the admin ticked (with possibly-edited labels).
  async function acceptProposedFields(
    index: number,
    selection: { label: string; type: "text" | "date" | "number"; value: string }[]
  ) {
    if (!isAdmin) return;
    if (selection.length === 0) return;

    // Build the full field list (existing + new) as the admin API's PUT
    // expects — it replaces the whole set. Existing questions keep their
    // ids by passing them through unchanged.
    function slugify(s: string): string {
      return s
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "field";
    }
    function norm(s: string): string {
      return s.toLowerCase().replace(/[^a-z0-9]/g, "");
    }
    // Skip any proposed field whose label matches an existing question's
    // label (normalised). Avoids duplicates like "Financial Year" being
    // added when the form already has "Financial year".
    const existingLabels = new Set(questions.map((q) => norm(q.label)));
    const dedupedSelection = selection.filter(
      (f) => !existingLabels.has(norm(f.label))
    );
    if (dedupedSelection.length === 0) return;

    const usedIds = new Set(questions.map((q) => q.id));
    const newFieldIds: string[] = [];
    // Default new fields to half-width and pack them into rows of 2. Keeps
    // the layout tidy without the admin having to hand-tune widths.
    const newRowStart = Math.max(0, ...questions.map((q) => q.row_order)) + 1;
    const payloadFields = [
      ...questions.map((q) => ({
        id: q.id,
        label: q.label,
        question_type: q.question_type,
        hint: q.hint,
        placeholder: q.placeholder,
        required: q.required,
        col_start: q.col_start,
        col_span: q.col_span,
        row_order: q.row_order,
        options: q.options,
      })),
      ...dedupedSelection.map((f, i) => {
        let id = `${group}.${slugify(f.label)}`;
        let n = 2;
        while (usedIds.has(id)) {
          id = `${group}.${slugify(f.label)}_${n++}`;
        }
        usedIds.add(id);
        newFieldIds.push(id);
        const isLeft = i % 2 === 0;
        return {
          id: "",
          label: f.label,
          question_type: f.type === "date" || f.type === "number" ? f.type : "text",
          hint: null,
          placeholder: null,
          required: false,
          col_start: isLeft ? 1 : 7,
          col_span: 6,
          row_order: newRowStart + Math.floor(i / 2),
          options: null,
        };
      }),
    ];

    try {
      const res = await fetch(
        `/api/admin/folder-forms/${encodeURIComponent(subcategoryId)}/${encodeURIComponent(group)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fields: payloadFields }),
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { message?: string }).message ?? "add_failed");
      }
    } catch (e) {
      setInstances((prev) =>
        prev.map((it, idx) =>
          idx === index
            ? { ...it, error: e instanceof Error ? e.message : "add_failed" }
            : it
        )
      );
      return;
    }

    // Stash the values against the new ids in local state. The router
    // refresh below reloads the questions list; the answers persist as
    // dirty state and can be Saved by the user.
    const valueByNewId: Record<string, string> = {};
    dedupedSelection.forEach((f, i) => {
      const id = newFieldIds[i];
      if (id) valueByNewId[id] = f.value;
    });
    setInstances((prev) =>
      prev.map((it, idx) =>
        idx === index
          ? {
              ...it,
              answers: { ...it.answers, ...valueByNewId },
              unmatched: undefined,
            }
          : it
      )
    );
    router.refresh();
  }

  async function removeInstance(index: number) {
    const inst = instances[index];
    if (!inst) return;
    if (inst.isNew) {
      setInstances((prev) => prev.filter((_, i) => i !== index));
      return;
    }
    if (!(await confirmDialog("Remove this entry?\nThis can't be undone.", { confirmLabel: "Remove" }))) return;
    try {
      // Delete any file uploads attached to this entry BEFORE we drop the
      // instance's answers — otherwise the file_objects rows are orphaned
      // in the folder's Documents pile.
      const fileIds = questions
        .filter((q) => q.question_type === "file")
        .map((q) => inst.answers[q.id])
        .filter((v): v is string => typeof v === "string" && v.length > 0);
      await Promise.all(
        fileIds.map((id) =>
          fetch(`/api/files/${encodeURIComponent(id)}`, {
            method: "DELETE",
          }).catch(() => {
            /* non-fatal — instance deletion still proceeds */
          })
        )
      );

      const res = await fetch(`/api/page-form/${encodeURIComponent(group)}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          instanceId: inst.instance_id,
          targetUserId,
          subcategoryId,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? "delete_failed");
      }
      setInstances((prev) => prev.filter((_, i) => i !== index));
    } catch (e) {
      setInstances((prev) =>
        prev.map((it, i) =>
          i === index
            ? {
                ...it,
                error: e instanceof Error ? e.message : "delete_failed",
              }
            : it
        )
      );
    }
  }

  // Compact summary table shown above the editable cards. Read-only
  // spreadsheet-style overview (matches the printed organiser layout so users
  // can see everything at a glance). Only rendered when there's more than one
  // entry — with a single card there's nothing to summarise.
  const summaryFields = questions.filter(
    (q) =>
      q.question_type !== "textarea" &&
      q.question_type !== "file" &&
      q.question_type !== "image" &&
      q.question_type !== "transactions_json"
  );

  // Cache: linked_entry question id → (instance_id → human label). Populated
  // via the same /api/linked-entries endpoint the LinkedEntryInput uses so
  // the summary table shows "Telstra — MyPlan — 0412 345 678" instead of
  // the raw instance id.
  const [linkedLabels, setLinkedLabels] = useState<
    Record<string, Record<string, string>>
  >({});
  useEffect(() => {
    const linkedQs = summaryFields.filter(
      (q) => q.question_type === "linked_entry" && q.linked_subcategory_id
    );
    if (linkedQs.length === 0) return;
    let cancelled = false;
    (async () => {
      const patch: Record<string, Record<string, string>> = {};
      for (const q of linkedQs) {
        try {
          const qs = new URLSearchParams({
            labelFields: (q.linked_label_fields ?? []).join(","),
          });
          if (targetUserId) qs.set("targetUserId", targetUserId);
          const res = await fetch(
            `/api/linked-entries/${encodeURIComponent(q.linked_subcategory_id!)}?${qs.toString()}`
          );
          if (!res.ok) continue;
          const body = (await res.json()) as {
            entries: { instance_id: string; label: string }[];
          };
          patch[q.id] = Object.fromEntries(
            body.entries.map((e) => [e.instance_id, e.label])
          );
        } catch {
          /* leave that question's labels unresolved */
        }
      }
      if (!cancelled && Object.keys(patch).length > 0) {
        setLinkedLabels((prev) => ({ ...prev, ...patch }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subcategoryId, targetUserId]);

  function summaryCellFor(
    q: PageQuestionRow,
    rawValue: string | null | undefined
  ): string {
    const v = (rawValue ?? "").toString();
    if (!v) return "";
    if (q.question_type === "linked_entry") {
      return linkedLabels[q.id]?.[v] ?? v;
    }
    return formatQuestionValue(q, v);
  }

  // Optional Current/Past grouping — see lib/repeater-archive.ts. When
  // active, instances split into two groups based on a designated date
  // field. Groups are display-only; the underlying instances array is
  // unchanged so save/edit state stays keyed by the same indices.
  const archive = getRepeaterArchive(subcategoryId);
  function isInstancePast(inst: InstanceState): boolean {
    if (!archive) return false;
    return isDateInPast(inst.answers[archive.dateFieldId] ?? null);
  }
  const currentInstances = archive
    ? instances.map((inst, i) => ({ inst, i })).filter(({ inst }) => !isInstancePast(inst))
    : [];
  const pastInstances = archive
    ? instances.map((inst, i) => ({ inst, i })).filter(({ inst }) => isInstancePast(inst))
    : [];
  const [showPast, setShowPast] = useState(false);
  // Unsaved entries must stay visible, so the Past group can't be collapsed
  // while it holds one (e.g. a ceased medication from an imported list).
  const pastOpen = showPast || pastInstances.some(({ inst }) => inst.isNew);

  return (
    <div className="space-y-6">
      {/* The whole list (every saved entry) as one PDF — same buttons as on
          single forms and on each entry. */}
      {pdfHref && instances.some((i) => !i.isNew) && (
        <div className="flex flex-wrap justify-end gap-2">
          <PdfActions
            downloadUrl={folderPdfUrl(subcategoryId ?? "", targetUserId)}
            shareUrl="/api/export/folder-pdf/email"
            shareBody={{ subcategoryId, targetUserId }}
            shareLabel="A PDF of the whole list, made by The Adulting Life"
            what="the whole list"
            offerDocuments={questions.some((q) => q.question_type === "file" || q.question_type === "image")}
          />
        </div>
      )}
      {/* AI planning sits top-right above the content on every page that has
          it (Life Goals, Meal Planning, these forms) — keep them consistent. */}
      {FORM_COACHES[subcategoryId] && (
        <div className="flex justify-end">
            <FormCoachButton
              subcategoryId={subcategoryId}
              questions={questions}
              targetUserId={targetUserId}
              onApply={(answers) => {
                setInstances((prev) => {
                  const ids = prev.map((i) => Number(i.instance_id)).filter((n) => Number.isFinite(n));
                  const next = ids.length ? Math.max(...ids) + 1 : 1;
                  return [
                    ...prev,
                    {
                      instance_id: String(next),
                      answers: { ...blankAnswers(), ...answers },
                      saving: false,
                      saved: false,
                      error: null,
                      isNew: true,
                    },
                  ];
                });
                setCoachAdded(true);
              }}
            />
        </div>
      )}
      {instances.length > 1 && summaryFields.length > 1 && (
        <div className="rounded-2xl border border-tal-line bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-tal-cream-soft text-tal-plum-soft text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left px-3 py-2 w-8">#</th>
                {summaryFields.map((q) => (
                  <th key={q.id} className="text-left px-3 py-2 whitespace-nowrap">
                    {q.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {instances.map((inst, i) => (
                <tr
                  key={inst.instance_id}
                  className="border-t border-tal-line hover:bg-tal-cream-soft/60 cursor-pointer"
                  onClick={() => {
                    const el = document.getElementById(
                      `entry-${inst.instance_id}`
                    );
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  <td className="px-3 py-2 text-tal-plum-soft">{i + 1}</td>
                  {summaryFields.map((q) => {
                    const cell = summaryCellFor(q, inst.answers[q.id]);
                    return (
                      <td key={q.id} className="px-3 py-2 whitespace-nowrap">
                        {cell || (
                          <span className="text-tal-plum-soft">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {instances.length === 0 && (
        <div className="rounded-2xl border border-dashed border-tal-line bg-white p-6 text-sm text-tal-plum-soft">
          No entries yet. Click <span className="font-medium">Add another</span>{" "}
          below to create the first one.
        </div>
      )}

      {(() => {
        function renderInstance(inst: InstanceState, i: number): React.ReactElement {
          return (
            <div
              key={inst.instance_id}
              data-entry
              id={`entry-${inst.instance_id}`}
              className="rounded-2xl border border-tal-line bg-white p-4"
            >
              <div className="flex items-center justify-between mb-3 gap-2">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-tal-plum-soft">
                  {/* The entry's own name when it has one (e.g. "Accident on 5th Street"). */}
                  {(titleQuestion && inst.answers[titleQuestion.id]?.trim()) ? (
                    <span className="normal-case tracking-normal text-sm font-medium text-tal-plum">
                      {inst.answers[titleQuestion.id]}
                    </span>
                  ) : (
                    <>Entry {i + 1}</>
                  )}
                  {inst.isNew && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-amber-900">
                      Not saved yet
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {!inst.isNew && (
                    <ShareButton
                      subcategoryId={subcategoryId}
                      itemKind="instance"
                      itemId={inst.instance_id}
                      itemLabel={`Entry ${i + 1} in ${subcategoryId}`}
                    />
                  )}
                  {!inst.isNew && pdfHref && (
                    <PdfActions
                      downloadUrl={folderPdfUrl(subcategoryId ?? "", targetUserId, inst.instance_id)}
                      shareUrl="/api/export/folder-pdf/email"
                      shareBody={{ subcategoryId, targetUserId, instanceId: inst.instance_id }}
                      shareLabel={`A PDF of this entry, made by The Adulting Life`}
                      what="this entry"
                      offerDocuments={questions.some((q) => q.question_type === "file" || q.question_type === "image")}
                    />
                  )}
                  {archive?.actions && !inst.isNew && (() => {
                    const past = isInstancePast(inst);
                    const label = past
                      ? archive.actions.reactivateLabel
                      : archive.actions.archiveLabel;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          archiveInstance(i, past ? "reactivate" : "archive")
                        }
                        disabled={inst.saving}
                        aria-label={label}
                        title={label}
                        className="group inline-flex items-center gap-1.5 h-9 pl-2 pr-2 rounded-xl border border-tal-line bg-white text-tal-plum hover:bg-tal-plum hover:text-white hover:border-tal-plum hover:pr-3 transition-all disabled:opacity-60"
                      >
                        {past ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path
                              d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path
                              d="M3 7h18v3H3zM5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10M9 14h6"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                        <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-medium group-hover:max-w-[8rem] transition-all">
                          {label}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => removeInstance(i)}
                    disabled={inst.saving}
                    aria-label="Remove entry"
                    title="Remove entry"
                    className="group inline-flex items-center gap-1.5 h-9 pl-2 pr-2 rounded-xl border border-tal-line bg-white text-red-700 hover:bg-red-600 hover:text-white hover:border-red-600 hover:pr-3 transition-all disabled:opacity-60"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path
                        d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 11v6M14 11v6"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-medium group-hover:max-w-[6rem] transition-all">
                      Remove
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-4">
                {layoutFields(questions.filter((q) => isVisible(q, inst.answers))).map(({ q, cls }) => (
                  <div
                    key={q.id}
                    className={
                      cls +
                      (inst.showMissing && isEmptyRequired(q, inst.answers[q.id])
                        ? " rounded-xl border-2 border-amber-400 bg-amber-50/60 p-2 -m-2"
                        : "")
                    }
                  >
                    <label className="block text-xs uppercase tracking-wider text-tal-plum-soft mb-1">
                      {q.label}
                      {q.required && <span className="text-red-500">*</span>}
                    </label>
                    <QuestionInput
                      question={q}
                      value={inst.answers[q.id] ?? ""}
                      onChange={(v) => updateAnswer(i, q.id, v)}
                      subcategoryId={subcategoryId}
                      targetUserId={targetUserId}
                      instanceId={inst.instance_id}
                      onScanned={(scan) => {
                        // eslint-disable-next-line no-console
                        console.log("[scan-debug] raw scan.fields:", scan.fields);
                        const { patch, unmatched, skipped } = scanResultToAnswersPatch(
                          questions,
                          scan,
                          inst.answers
                        );
                        // eslint-disable-next-line no-console
                        console.log("[scan-debug] mapping:", { patch, unmatched, skipped });
                        for (const [qid, val] of Object.entries(patch)) {
                          updateAnswer(i, qid, val);
                        }
                        // Portrait cropped from the passport / licence scan.
                        const portraitQ = questions.find((x) => x.question_type === "image");
                        if (scan.portraitFileId && portraitQ) {
                          updateAnswer(i, portraitQ.id, scan.portraitFileId);
                        }
                        if (isAdmin && unmatched.length > 0) {
                          setInstances((prev) =>
                            prev.map((it, idx) =>
                              idx === i ? { ...it, unmatched } : it
                            )
                          );
                        }
                        void autoLinkFromScan(
                          i,
                          scan,
                          questions,
                          inst.answers,
                          targetUserId,
                          (qid, val) => updateAnswer(i, qid, val)
                        );
                        return summariseScanOutcome(questions, patch, skipped);
                      }}
                    />
                    {q.hint && (
                      <div className="text-xs text-tal-plum-soft mt-1">
                        {q.hint}
                      </div>
                    )}
                    {inst.showMissing && isEmptyRequired(q, inst.answers[q.id]) && (
                      <div role="status" className="mt-1.5 text-sm font-medium text-amber-900">
                        Required — fill this in so this entry is complete.
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {ENTRY_PHOTOS[subcategoryId ?? ""] && (
                <EntryPhotos
                  subcategoryId={subcategoryId ?? ""}
                  instanceId={inst.instance_id}
                  targetUserId={targetUserId}
                  label={ENTRY_PHOTOS[subcategoryId ?? ""].label}
                  hint={ENTRY_PHOTOS[subcategoryId ?? ""].hint}
                />
              )}

              {(subcategoryId === "employment.wages_summaries" ||
                subcategoryId === "employment.annual_payment_summary") &&
                !inst.isNew && (
                  <WagesToBudget
                    instanceId={inst.instance_id}
                    targetUserId={targetUserId}
                    source={subcategoryId === "employment.annual_payment_summary" ? "annual" : "wages"}
                  />
                )}

              {subcategoryId === "admin.loan_statements" && <LoanPayoffEstimate answers={inst.answers} />}
              {subcategoryId === "admin.investments_deeds" && !inst.isNew && <ProjectInvestmentButton answers={inst.answers} />}

              {subcategoryId && (
                <LinkedChildren subcategoryId={subcategoryId} instanceId={inst.instance_id} targetUserId={targetUserId} />
              )}

              {(subcategoryId === "health.scripts" || subcategoryId === "health.medication_list") && (
                <ScriptMedicationLink
                  folder={subcategoryId === "health.scripts" ? "scripts" : "medications"}
                  instanceId={inst.instance_id}
                  targetUserId={targetUserId}
                />
              )}

              {inst.error && (
                <div className="mt-4 p-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl">
                  {inst.error}
                </div>
              )}

              {isAdmin && inst.unmatched && inst.unmatched.length > 0 && (
                <ProposedFieldsWidget
                  unmatched={inst.unmatched}
                  onDismiss={() =>
                    setInstances((prev) =>
                      prev.map((it, idx) =>
                        idx === i ? { ...it, unmatched: undefined } : it
                      )
                    )
                  }
                  onAccept={(sel) => void acceptProposedFields(i, sel)}
                />
              )}

              <div className="mt-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => saveInstance(i)}
                  disabled={inst.saving}
                  className="h-10 px-4 rounded-xl bg-black text-white text-sm font-medium disabled:opacity-60"
                >
                  {inst.saving ? "Saving…" : "Save"}
                </button>
                {inst.saved && (
                  <span className="text-sm text-green-700">Saved.</span>
                )}
                {isAdmin && (
                  <a
                    href={`/admin/folder-forms/${encodeURIComponent(subcategoryId)}`}
                    className="ml-auto h-10 px-4 rounded-xl border border-tal-line text-tal-plum hover:bg-tal-cream-soft flex items-center gap-1.5 text-sm"
                  >
                    <EditFormIcon />
                    Edit form
                  </a>
                )}
              </div>
            </div>
          );
        }

        // Ungrouped: just render every instance in one flat list (default
        // behaviour for every folder except those in the archive config).
        if (!archive) {
          return <>{instances.map((inst, i) => renderInstance(inst, i))}</>;
        }

        // Grouped: Current cards first (always visible), then a Past
        // heading with a toggle to reveal past cards. Preserves the
        // original index `i` inside each card so save/edit state stays
        // wired to the right instance.
        return (
          <>
            {currentInstances.length > 0 && (
              <>
                <h3 className="font-display text-tal-plum text-sm uppercase tracking-widest">
                  {archive.currentLabel}
                </h3>
                {currentInstances.map(({ inst, i }) => renderInstance(inst, i))}
              </>
            )}
            {pastInstances.length > 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowPast((v) => !v)}
                  aria-expanded={pastOpen}
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-tal-line bg-white/70 px-4 py-3 text-left hover:bg-tal-cream-soft"
                >
                  <span className="font-display text-tal-plum text-sm uppercase tracking-widest">
                    {archive.pastLabel}{" "}
                    <span className="ml-1 text-tal-plum-soft normal-case tracking-normal font-normal">
                      ({pastInstances.length})
                    </span>
                  </span>
                  <span className="text-tal-plum-soft text-lg" aria-hidden>
                    {pastOpen ? "−" : "+"}
                  </span>
                </button>
                {pastOpen && (
                  <div className="mt-4 space-y-6">
                    {pastInstances.map(({ inst, i }) => renderInstance(inst, i))}
                  </div>
                )}
              </div>
            )}
          </>
        );
      })()}

      {importError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {importError}
        </div>
      )}

      {coachAdded && instances.some((i) => i.isNew && !i.saved) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your AI draft has been added as a new entry above. Check it, change anything you like,
          then press <strong>Save</strong> on that entry.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={addInstance}
          className="h-10 px-4 rounded-xl border border-tal-line bg-white text-tal-plum text-sm font-medium hover:bg-tal-cream-soft"
        >
          + Add another
        </button>
        {offerListImport && (
          <>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              disabled={importing}
              className="h-10 px-4 rounded-xl border border-tal-line bg-white text-tal-plum text-sm font-medium hover:bg-tal-cream-soft disabled:opacity-60"
            >
              {importing ? "Reading your list…" : "Upload or scan a list"}
            </button>
            {!importing && (
              <ScanDemoButton
                subcategoryId={subcategoryId ?? ""}
                scanLabel="Upload or scan a list"
                className="h-10"
              />
            )}
          </>
        )}
        <input
          ref={importRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void importList(file);
          }}
        />
      </div>

      {unsavedNewCount > 1 && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-lg">
          <p className="text-sm text-amber-900">
            {importedCount != null
              ? `Added ${importedCount} ${importedCount === 1 ? "entry" : "entries"} from your file. `
              : ""}
            <span className="font-medium">
              {unsavedNewCount} entries are not saved yet.
            </span>{" "}
            Each Save button only saves its own entry.
          </p>
          <button
            type="button"
            onClick={saveAllNew}
            disabled={savingAll}
            className="h-10 px-4 rounded-xl bg-black text-white text-sm font-medium disabled:opacity-60"
          >
            {savingAll ? "Saving…" : `Save all ${unsavedNewCount} entries`}
          </button>
        </div>
      )}

      {importConsent.pendingKind && (
        <AiConsentGate
          kind={importConsent.pendingKind}
          onGranted={importConsent.onGranted}
          onCancel={importConsent.onCancel}
        />
      )}
    </div>
  );
}

// Admin-only inline widget. Renders when a scan returned fields that don't
// match any existing question. Admin ticks the ones worth keeping, can
// rename the label, then hits "Add to form" — the API adds the questions,
// and the extracted values get stashed against them on the current entry.
function ProposedFieldsWidget({
  unmatched,
  onAccept,
  onDismiss,
}: {
  unmatched: { label: string; type: "text" | "date" | "number"; value: string }[];
  onAccept: (selection: { label: string; type: "text" | "date" | "number"; value: string }[]) => void;
  onDismiss: () => void;
}) {
  const [rows, setRows] = useState(() =>
    unmatched.map((u) => ({ ...u, selected: true, editedLabel: u.label }))
  );
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div>
          <div className="text-sm font-medium text-amber-900">
            AI found {unmatched.length} extra field
            {unmatched.length === 1 ? "" : "s"} in this document
          </div>
          <div className="text-xs text-amber-900/80">
            Tick the ones worth keeping and they&apos;ll be added to the form.
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          disabled={busy}
          className="text-xs text-amber-900/70 hover:underline disabled:opacity-60"
        >
          Dismiss
        </button>
      </div>
      <ul className="space-y-2 mb-3">
        {rows.map((r, idx) => (
          <li
            key={idx}
            className="flex items-start gap-3 rounded-xl bg-white border border-amber-200 px-3 py-2"
          >
            <input
              type="checkbox"
              checked={r.selected}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((x, i) =>
                    i === idx ? { ...x, selected: e.target.checked } : x
                  )
                )
              }
              className="mt-1 h-4 w-4"
            />
            <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={r.editedLabel}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, editedLabel: e.target.value } : x
                    )
                  )
                }
                className="col-span-1 h-8 rounded-md border border-tal-line px-2 text-sm"
              />
              <div className="sm:col-span-2 text-xs text-tal-plum-soft truncate self-center">
                <span className="uppercase tracking-wider mr-2">{r.type}</span>
                {r.value}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy || !rows.some((r) => r.selected)}
        onClick={async () => {
          setBusy(true);
          try {
            await onAccept(
              rows
                .filter((r) => r.selected && r.editedLabel.trim().length > 0)
                .map((r) => ({
                  label: r.editedLabel.trim(),
                  type: r.type,
                  value: r.value,
                }))
            );
          } finally {
            setBusy(false);
          }
        }}
        className="h-9 px-4 rounded-xl bg-amber-600 text-white text-sm font-medium disabled:opacity-60"
      >
        {busy ? "Adding…" : "Add to form"}
      </button>
    </div>
  );
}

function ImagePreview({ fileId }: { fileId: string }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  async function loadPreview() {
    if (!fileId) return;
    const res = await fetch(`/api/files/${fileId}`);
    if (res.ok) {
      const { url } = (await res.json()) as { url: string };
      setPreviewUrl(url);
    }
  }

  return (
    <div className="rounded-xl border border-tal-line bg-white p-3">
      <button
        type="button"
        onClick={loadPreview}
        className="no-hover-fx h-20 w-16 rounded-lg bg-tal-cream-soft border border-tal-line overflow-hidden flex items-center justify-center text-xs text-tal-plum-soft"
        aria-label="Preview image"
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="Uploaded image preview" className="h-full w-full object-cover" />
        ) : fileId ? (
          "Tap to preview"
        ) : (
          "No image"
        )}
      </button>
      <div className="text-xs text-tal-plum-soft mt-2">
        Use <span className="font-medium">Upload</span> above to set or replace.
      </div>
    </div>
  );
}

function EditFormIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 20h4l10-10-4-4L4 16v4z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M14 6l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
