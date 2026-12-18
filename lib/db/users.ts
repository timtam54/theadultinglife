import { createServiceClient } from "@/lib/supabase/server";
import type { UserRow } from "./types";

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  if (error) throw error;
  return (data as UserRow | null) ?? null;
}

export async function findUserById(id: string): Promise<UserRow | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as UserRow | null) ?? null;
}

export async function findUserByPasswordTokenHash(
  tokenHash: string
): Promise<UserRow | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("password_set_token_hash", tokenHash)
    .maybeSingle();
  if (error) throw error;
  return (data as UserRow | null) ?? null;
}

export async function findUserByPinResetTokenHash(
  tokenHash: string
): Promise<UserRow | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("pin_reset_token_hash", tokenHash)
    .maybeSingle();
  if (error) throw error;
  return (data as UserRow | null) ?? null;
}

// Every new account starts as an ordinary user. Superusers are only ever
// promoted deliberately (an early "name contains donna" shortcut made any
// customer called Donna an admin — removed Dec 2026).
function initialRoleFor(): "u" {
  return "u";
}

function guessFirstName(name: string | null | undefined, email: string): string {
  if (name && name.trim()) return name.trim().split(/\s+/)[0];
  return email.split("@")[0];
}

export async function createUser(input: {
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
  authProvider?: string | null;
  authProviderId?: string | null;
  passwordHash?: string | null;
}): Promise<UserRow> {
  const supabase = createServiceClient();

  const firstName = guessFirstName(input.name, input.email);
  const familyGroupName = `${firstName}'s Family`;

  const { data: group, error: groupError } = await supabase
    .from("family_groups")
    .insert({ name: familyGroupName })
    .select("*")
    .single();
  if (groupError || !group) throw groupError ?? new Error("createUser: family_group insert failed");

  const { data, error } = await supabase
    .from("users")
    .insert({
      family_group_id: group.id,
      email: input.email.toLowerCase(),
      name: input.name ?? null,
      first_name: firstName,
      avatar_url: input.avatarUrl ?? null,
      auth_provider: input.authProvider ?? null,
      auth_provider_id: input.authProviderId ?? null,
      password_hash: input.passwordHash ?? null,
      role: initialRoleFor(),
      member_kind: "adult",
      is_primary: true,
      order_index: 0,
    })
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("createUser failed");
  return data as UserRow;
}

export async function listAllUsers(): Promise<UserRow[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as UserRow[] | null) ?? [];
}

export async function isUserInFamilyGroup(
  userId: string,
  familyGroupId: string
): Promise<boolean> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("id")
    .eq("id", userId)
    .eq("family_group_id", familyGroupId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

// Active family members. Archived users (archived_at is not null) are
// hidden — they still exist in the database with all their answers
// intact, but no downstream surface (pickers, map, exports, emergency)
// should show them. Use `listUsersInFamilyGroupIncludingArchived` when
// the caller needs to render an "Archived" tab.
export async function listUsersInFamilyGroup(
  familyGroupId: string
): Promise<UserRow[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("family_group_id", familyGroupId)
    .is("archived_at", null)
    .order("is_primary", { ascending: false })
    .order("order_index", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data as UserRow[] | null) ?? [];
}

export async function listUsersInFamilyGroupIncludingArchived(
  familyGroupId: string
): Promise<UserRow[]> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("family_group_id", familyGroupId)
    .order("is_primary", { ascending: false })
    .order("archived_at", { ascending: true, nullsFirst: true })
    .order("order_index", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data as UserRow[] | null) ?? [];
}

export async function archiveFamilyUser(
  id: string,
  familyGroupId: string
): Promise<UserRow> {
  const supabase = createServiceClient();
  const { data: existing, error: exErr } = await supabase
    .from("users")
    .select("is_primary, family_group_id")
    .eq("id", id)
    .maybeSingle();
  if (exErr) throw exErr;
  if (!existing || (existing as { family_group_id: string }).family_group_id !== familyGroupId) {
    throw new Error("not_found");
  }
  if ((existing as { is_primary: boolean }).is_primary) {
    throw new Error("cannot_archive_primary");
  }
  const { data, error } = await supabase
    .from("users")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("archive_failed");
  return data as UserRow;
}

export async function unarchiveFamilyUser(
  id: string,
  familyGroupId: string
): Promise<UserRow> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .update({ archived_at: null })
    .eq("id", id)
    .eq("family_group_id", familyGroupId)
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("unarchive_failed");
  return data as UserRow;
}

export async function insertFamilyUser(input: {
  familyGroupId: string;
  firstName: string;
  lastName?: string | null;
  memberKind: "adult" | "child";
  email?: string | null;
  orderIndex?: number;
  birthday?: string | null;
  mobilePhone?: string | null;
  homePhone?: string | null;
  homeAddress?: string | null;
  mailingAddress?: string | null;
  bankBsb?: string | null;
  bankAccountNumber?: string | null;
  superFund?: string | null;
  superMemberNumber?: string | null;
}): Promise<UserRow> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .insert({
      family_group_id: input.familyGroupId,
      first_name: input.firstName,
      last_name: input.lastName ?? null,
      name: [input.firstName, input.lastName].filter(Boolean).join(" "),
      email: input.email ? input.email.toLowerCase() : null,
      member_kind: input.memberKind,
      role: "u",
      is_primary: false,
      order_index: input.orderIndex ?? 0,
      birthday: input.birthday ?? null,
      mobile_phone: input.mobilePhone ?? null,
      home_phone: input.homePhone ?? null,
      home_address: input.homeAddress ?? null,
      mailing_address: input.mailingAddress ?? null,
      bank_bsb: input.bankBsb ?? null,
      bank_account_number: input.bankAccountNumber ?? null,
      super_fund: input.superFund ?? null,
      super_member_number: input.superMemberNumber ?? null,
    })
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("insertFamilyUser failed");
  return data as UserRow;
}

export async function updateFamilyUser(
  id: string,
  familyGroupId: string,
  patch: {
    firstName?: string;
    lastName?: string | null;
    memberKind?: "adult" | "child";
    email?: string | null;
    orderIndex?: number;
    birthday?: string | null;
    mobilePhone?: string | null;
    homePhone?: string | null;
    homeAddress?: string | null;
    mailingAddress?: string | null;
    bankBsb?: string | null;
    bankAccountNumber?: string | null;
    superFund?: string | null;
    superMemberNumber?: string | null;
  }
): Promise<UserRow> {
  const supabase = createServiceClient();
  const update: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.firstName !== undefined) update.first_name = patch.firstName;
  if (patch.lastName !== undefined) update.last_name = patch.lastName;
  if (patch.memberKind !== undefined) update.member_kind = patch.memberKind;
  if (patch.email !== undefined) update.email = patch.email ? patch.email.toLowerCase() : null;
  if (patch.orderIndex !== undefined) update.order_index = patch.orderIndex;
  if (patch.birthday !== undefined) update.birthday = patch.birthday;
  if (patch.mobilePhone !== undefined) update.mobile_phone = patch.mobilePhone;
  if (patch.homePhone !== undefined) update.home_phone = patch.homePhone;
  if (patch.homeAddress !== undefined) update.home_address = patch.homeAddress;
  if (patch.mailingAddress !== undefined) update.mailing_address = patch.mailingAddress;
  if (patch.bankBsb !== undefined) update.bank_bsb = patch.bankBsb;
  if (patch.bankAccountNumber !== undefined) update.bank_account_number = patch.bankAccountNumber;
  if (patch.superFund !== undefined) update.super_fund = patch.superFund;
  if (patch.superMemberNumber !== undefined) update.super_member_number = patch.superMemberNumber;
  if (patch.firstName !== undefined || patch.lastName !== undefined) {
    const { data: current } = await supabase
      .from("users")
      .select("first_name, last_name")
      .eq("id", id)
      .maybeSingle();
    const first = patch.firstName ?? (current?.first_name as string | null) ?? "";
    const last = patch.lastName ?? (current?.last_name as string | null) ?? "";
    update.name = [first, last].filter(Boolean).join(" ");
  }
  const { data, error } = await supabase
    .from("users")
    .update(update)
    .eq("id", id)
    .eq("family_group_id", familyGroupId)
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("updateFamilyUser failed");
  return data as UserRow;
}

export async function deleteFamilyUser(
  id: string,
  familyGroupId: string
): Promise<void> {
  const supabase = createServiceClient();
  const { data: row, error: readError } = await supabase
    .from("users")
    .select("is_primary")
    .eq("id", id)
    .eq("family_group_id", familyGroupId)
    .maybeSingle();
  if (readError) throw readError;
  if (!row) return;
  if ((row as { is_primary: boolean }).is_primary) {
    throw new Error("cannot_delete_primary");
  }
  const { error } = await supabase
    .from("users")
    .delete()
    .eq("id", id)
    .eq("family_group_id", familyGroupId);
  if (error) throw error;
}

export async function updateUser(
  id: string,
  patch: Partial<
    Pick<
      UserRow,
      | "name"
      | "avatar_url"
      | "auth_provider"
      | "auth_provider_id"
      | "password_hash"
      | "password_set_token_hash"
      | "password_set_expires_at"
      | "timezone"
      | "square_customer_id"
      | "square_subscription_id"
      | "stripe_customer_id"
      | "stripe_subscription_id"
      | "subscription_plan"
      | "subscription_trial_end"
      | "subscription_period_end"
      | "subscription_payment_failed_at"
      | "subscription_status"
      | "subscribe_prompt_dismissed_at"
      | "promo_code_used"
      | "deleted_at"
      | "age_confirmed_at"
      | "welcomed_at"
      | "terms_accepted_at"
      | "privacy_accepted_at"
      | "birthday"
      | "mobile_phone"
      | "home_phone"
      | "home_address"
      | "mailing_address"
      | "tour_completed_at"
      | "planner_tour_completed_at"
      | "demo_seeded_at"
      | "app_pin_hash"
      | "app_pin_set_at"
      | "pin_failed_attempts"
      | "pin_locked_until"
      | "pin_reset_token_hash"
      | "pin_reset_expires_at"
      | "webauthn_challenge"
      | "webauthn_challenge_expires_at"
    >
  >
): Promise<UserRow> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error || !data) throw error ?? new Error("updateUser failed");
  return data as UserRow;
}

export async function markSubscribePromptDismissed(userId: string): Promise<void> {
  const supabase = createServiceClient();
  const { error } = await supabase
    .from("users")
    .update({
      subscribe_prompt_dismissed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
  if (error) throw error;
}

export async function findUserByStripeCustomerId(customerId: string): Promise<UserRow | null> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("stripe_customer_id", customerId)
    .maybeSingle();
  if (error) throw error;
  return (data as UserRow | null) ?? null;
}
