import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { PageQuestionRow } from "@/lib/db/types";

// Folders whose form links each entry to an entry in another ("parent")
// folder — a bank statement to its bank account, a transcript to its
// institution. Until the parent folder has an entry, the link dropdown is
// empty, so the folder page shows a "First, add …" block (see
// components/LinkedParentNotice.tsx) with a button to the parent folder.

/** What to call the parent and why it's needed, per child folder. */
const COPY: Record<string, { thing: string; why: string }> = {
  "education.tertiary_reports": {
    thing: "an institution",
    why: "Transcripts and certificates are linked to the institution and course you add in Tertiary Education.",
  },
  "education.primary_reports": {
    thing: "a school",
    why: "Reports and certificates are linked to the school you add in Primary Education.",
  },
  "education.secondary_reports": {
    thing: "a school",
    why: "Reports and certificates are linked to the school you add in Secondary Education.",
  },
  "admin.bank_statements": {
    thing: "a bank account",
    why: "Each statement is linked to the account you add in List of Bank Accounts & Advisers.",
  },
  "admin.loan_statements": {
    thing: "a loan",
    why: "Each statement is linked to the loan you add in Loans.",
  },
  "admin.super_statement_documents": {
    thing: "a super fund",
    why: "Each statement is linked to the fund you add in Superannuation Funds.",
  },
  "admin.electricity_gas_bills": {
    thing: "an electricity or gas account",
    why: "Each bill is linked to the account you add in Electricity & Gas Accounts.",
  },
  "admin.telephone_devices_statements": {
    thing: "a phone or device contract",
    why: "Each statement is linked to the contract or plan you add in Telephones & Devices Contracts.",
  },
  "admin.rates_water": {
    thing: "a property",
    why: "Each bill is linked to the property you add in Property Records.",
  },
  "personal.property_documents": {
    thing: "a property",
    why: "Each document is linked to the property you add in Home / Property – Rent.",
  },
  "health.medication_list": {
    thing: "a script",
    why: "Each medication can be linked to its script in Copies of Scripts / Prescriptions.",
  },
};

export interface LinkedParentNeeded {
  parentId: string;
  parentName: string;
  parentHref: string;
  thing: string;
  why: string;
}

/** For a folder's form: the parent folders that still have no entries for
 *  this person (so the link dropdown would be empty). */
export async function emptyLinkedParents(
  subcategoryId: string,
  questions: PageQuestionRow[],
  userId: string,
  targetUserParam: string | null
): Promise<LinkedParentNeeded[]> {
  const parentIds = Array.from(
    new Set(
      questions
        .filter((q) => q.question_type === "linked_entry" && q.linked_subcategory_id)
        .map((q) => q.linked_subcategory_id!)
    )
  );
  if (parentIds.length === 0) return [];

  const supabase = createServiceClient();
  const [subsRes, qsRes] = await Promise.all([
    supabase.from("subcategories").select("id, name, category_id").in("id", parentIds),
    supabase.from("page_questions").select("id, subcategory_id").in("subcategory_id", parentIds),
  ]);
  if (subsRes.error) throw subsRes.error;
  if (qsRes.error) throw qsRes.error;
  const parentQs = (qsRes.data ?? []) as { id: string; subcategory_id: string }[];

  const out: LinkedParentNeeded[] = [];
  for (const sub of (subsRes.data ?? []) as { id: string; name: string; category_id: string }[]) {
    const ids = parentQs.filter((q) => q.subcategory_id === sub.id).map((q) => q.id);
    if (ids.length) {
      // Same test as the dropdown (/api/linked-entries): any answered field.
      const { count, error } = await supabase
        .from("question_responses")
        .select("question_id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("question_id", ids)
        .not("value", "is", null)
        .neq("value", "");
      if (error) throw error;
      if ((count ?? 0) > 0) continue;
    }
    const copy = COPY[subcategoryId] ?? {
      thing: `an entry in ${sub.name}`,
      why: `Entries here are linked to what you add in ${sub.name}.`,
    };
    const qs = targetUserParam ? `?user=${encodeURIComponent(targetUserParam)}` : "";
    out.push({
      parentId: sub.id,
      parentName: sub.name,
      parentHref: `/records/${sub.category_id}/${encodeURIComponent(sub.id)}${qs}`,
      ...copy,
    });
  }
  return out;
}
