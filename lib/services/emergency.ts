import { listUsersInFamilyGroup } from "@/lib/db/users";
import { createServiceClient } from "@/lib/supabase/server";
import type { PageQuestionRow, UserRow } from "@/lib/db/types";
import { formatQuestionValue } from "@/lib/services/format-question-value";

// Curated list of subcategories most useful in an emergency.
// Ordered by "most useful when the phone rings".
export const EMERGENCY_SUBCATEGORIES: {
  id: string;
  label: string;
  category: "personal" | "health" | "admin";
}[] = [
  { id: "personal.emergency_contacts", label: "Emergency contacts", category: "personal" },
  { id: "health.medical_advisers", label: "Doctors & medical advisers", category: "health" },
  { id: "health.medication_list", label: "Current medications", category: "health" },
  { id: "health.health_insurance_cards", label: "Medicare & health card", category: "health" },
  { id: "health.health_insurance", label: "Health insurance", category: "health" },
  { id: "personal.licences_ids", label: "Licence & ID", category: "personal" },
  { id: "personal.advanced_health_directive", label: "Advanced health directive", category: "personal" },
  { id: "personal.will_funeral", label: "Will & funeral instructions", category: "personal" },
  { id: "personal.power_of_attorney", label: "Power of attorney", category: "personal" },
  { id: "health.life_insurance", label: "Life insurance", category: "health" },
  { id: "admin.home_insurance", label: "Home insurance", category: "admin" },
  { id: "admin.vehicle_insurance", label: "Vehicle insurance", category: "admin" },
];

export interface EmergencyField {
  label: string;
  value: string;
}

export interface EmergencyRecord {
  id: string; // instance_id
  userId: string;
  userName: string;
  subcategoryId: string;
  subcategoryLabel: string;
  title: string; // best-effort title (first non-empty field value)
  fields: EmergencyField[];
  categoryId: string;
}

export interface EmergencySection {
  subcategoryId: string;
  label: string;
  category: "personal" | "health" | "admin";
  records: EmergencyRecord[];
}

function displayName(u: UserRow): string {
  return (
    [u.first_name, u.last_name].filter(Boolean).join(" ") ||
    u.name ||
    u.email ||
    "Family member"
  );
}

// Fetch page_questions + question_responses for the given subcategories,
// then group responses by (user_id, instance_id) into "records" for the
// emergency view. Everything is form-mode now.
export async function buildEmergencyView(
  familyGroupId: string
): Promise<{ sections: EmergencySection[]; totalRecords: number; users: UserRow[] }> {
  const users = await listUsersInFamilyGroup(familyGroupId);
  const nameById = new Map(users.map((u) => [u.id, displayName(u)]));
  const userIds = users.map((u) => u.id);
  const subcategoryIds = EMERGENCY_SUBCATEGORIES.map((s) => s.id);

  if (users.length === 0) {
    return { sections: [], totalRecords: 0, users };
  }

  const supabase = createServiceClient();

  // All questions across all emergency subcategories, indexed by id + subcat.
  const { data: qData, error: qErr } = await supabase
    .from("page_questions")
    .select("*")
    .in("subcategory_id", subcategoryIds);
  if (qErr) throw qErr;
  const questions = (qData as PageQuestionRow[]) ?? [];
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const questionIdsBySubcat = new Map<string, string[]>();
  for (const q of questions) {
    if (!q.subcategory_id) continue;
    const arr = questionIdsBySubcat.get(q.subcategory_id) ?? [];
    arr.push(q.id);
    questionIdsBySubcat.set(q.subcategory_id, arr);
  }

  // All responses for those question ids for these family members.
  const allQuestionIds = questions.map((q) => q.id);
  let responses: {
    user_id: string;
    question_id: string;
    instance_id: string;
    value: string | null;
  }[] = [];
  if (allQuestionIds.length > 0) {
    const { data: rData, error: rErr } = await supabase
      .from("question_responses")
      .select("user_id, question_id, instance_id, value")
      .in("user_id", userIds)
      .in("question_id", allQuestionIds);
    if (rErr) throw rErr;
    responses = (rData ?? []) as typeof responses;
  }

  // Uploaded documents are stored as file ids — show their names instead.
  const fileIds = Array.from(
    new Set(
      responses
        .filter((r) => {
          const t = questionById.get(r.question_id)?.question_type;
          return r.value && (t === "file" || t === "image");
        })
        .map((r) => r.value!)
    )
  );
  const fileNameById = new Map<string, string>();
  if (fileIds.length > 0) {
    const { data: fData, error: fErr } = await supabase
      .from("file_objects")
      .select("id, filename")
      .in("id", fileIds);
    if (fErr) throw fErr;
    for (const f of (fData ?? []) as { id: string; filename: string }[]) fileNameById.set(f.id, f.filename);
  }

  // Links to another folder's entry (e.g. a medication's script) are stored
  // as that entry's instance id — show the entry's label instead, built the
  // same way as the link dropdown (/api/linked-entries).
  const linkedLabel = await linkedEntryLabels(
    questions.filter((q) => q.question_type === "linked_entry"),
    responses,
    userIds
  );

  // Group into records: key = subcategory_id + user_id + instance_id.
  interface Bucket {
    userId: string;
    subcategoryId: string;
    instanceId: string;
    raw: Map<string, string>;
  }
  const bucketByKey = new Map<string, Bucket>();
  for (const r of responses) {
    if (!r.value) continue;
    const q = questionById.get(r.question_id);
    if (!q || !q.subcategory_id) continue;
    const key = `${q.subcategory_id}${r.user_id}${r.instance_id}`;
    const b = bucketByKey.get(key) ?? {
      userId: r.user_id,
      subcategoryId: q.subcategory_id,
      instanceId: r.instance_id,
      raw: new Map<string, string>(),
    };
    b.raw.set(q.id, r.value);
    bucketByKey.set(key, b);
  }

  // Each folder's questions in form order (row, then left to right).
  const orderedQuestions = new Map<string, PageQuestionRow[]>();
  for (const [subId, ids] of questionIdsBySubcat) {
    orderedQuestions.set(
      subId,
      ids
        .map((id) => questionById.get(id)!)
        .sort((a, b) => a.row_order - b.row_order || a.col_start - b.col_start)
    );
  }

  function readableFields(b: Bucket): EmergencyField[] {
    const out: EmergencyField[] = [];
    for (const q of orderedQuestions.get(b.subcategoryId) ?? []) {
      const raw = b.raw.get(q.id)?.trim();
      if (!raw) continue;
      let value: string;
      if (q.question_type === "file" || q.question_type === "image") {
        value = fileNameById.get(raw) ?? "Document attached";
      } else if (q.question_type === "linked_entry") {
        value = linkedLabel.get(`${q.id}|${b.userId}|${raw}`) ?? "";
      } else if (q.question_type === "transactions_json") {
        continue;
      } else {
        value = formatQuestionValue(q, raw).trim();
      }
      if (value) out.push({ label: q.label, value });
    }
    return out;
  }

  const sections: EmergencySection[] = EMERGENCY_SUBCATEGORIES.map((meta) => {
    const buckets = Array.from(bucketByKey.values()).filter(
      (b) => b.subcategoryId === meta.id
    );
    const records: EmergencyRecord[] = buckets.map((b) => {
      const fields = readableFields(b);
      // Best-effort title: first field that isn't a document.
      const fileLabels = new Set(
        (orderedQuestions.get(b.subcategoryId) ?? [])
          .filter((q) => q.question_type === "file" || q.question_type === "image")
          .map((q) => q.label)
      );
      const first = fields.find((f) => f.value && !fileLabels.has(f.label))?.value ?? "";
      return {
        id: b.instanceId,
        userId: b.userId,
        userName: nameById.get(b.userId) ?? "",
        subcategoryId: b.subcategoryId,
        subcategoryLabel: meta.label,
        title: first || meta.label,
        fields,
        categoryId: meta.category,
      };
    });
    return {
      subcategoryId: meta.id,
      label: meta.label,
      category: meta.category,
      records,
    };
  });

  const totalRecords = sections.reduce((a, s) => a + s.records.length, 0);
  return { sections, totalRecords, users };
}

/** "question id|user id|linked instance id" → the linked entry's label
 *  (its label fields joined with " — "), for every linked_entry answer. */
async function linkedEntryLabels(
  linkQuestions: PageQuestionRow[],
  responses: { user_id: string; question_id: string; value: string | null }[],
  userIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = linkQuestions.filter((q) => q.linked_subcategory_id);
  if (wanted.length === 0 || userIds.length === 0) return out;
  const supabase = createServiceClient();
  for (const lq of wanted) {
    const picks = responses.filter((r) => r.question_id === lq.id && r.value);
    if (picks.length === 0) continue;
    const { data: srcQ, error: sqErr } = await supabase
      .from("page_questions")
      .select("*")
      .eq("subcategory_id", lq.linked_subcategory_id!);
    if (sqErr) throw sqErr;
    const srcQuestions = (srcQ as PageQuestionRow[]) ?? [];
    const srcById = new Map(srcQuestions.map((q) => [q.id, q]));
    const labelFields = lq.linked_label_fields?.length
      ? lq.linked_label_fields
      : srcQuestions.filter((q) => q.question_type === "text").slice(0, 1).map((q) => q.id);
    if (labelFields.length === 0) continue;
    const { data: srcR, error: srErr } = await supabase
      .from("question_responses")
      .select("user_id, question_id, instance_id, value")
      .in("user_id", userIds)
      .in("question_id", labelFields);
    if (srErr) throw srErr;
    const vals = new Map<string, string>(); // user|instance|question → value
    for (const r of (srcR ?? []) as { user_id: string; question_id: string; instance_id: string; value: string | null }[]) {
      if (r.value) vals.set(`${r.user_id}|${r.instance_id || "default"}|${r.question_id}`, r.value);
    }
    for (const p of picks) {
      const parts = labelFields
        .map((qid) => {
          const raw = vals.get(`${p.user_id}|${p.value}|${qid}`)?.trim();
          return raw ? formatQuestionValue(srcById.get(qid), raw).trim() : "";
        })
        .filter(Boolean);
      if (parts.length) out.set(`${lq.id}|${p.user_id}|${p.value}`, parts.join(" — "));
    }
  }
  return out;
}
