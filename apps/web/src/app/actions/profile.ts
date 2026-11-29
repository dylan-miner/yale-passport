"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMyProfile, requireUser } from "@/lib/auth";
import { canonicalCity } from "@/lib/location/metros";
import { confirmLocation } from "@/lib/location/lifecycle";
import { CONSENT_KEYS, type ConsentKey, type WorkEntry } from "@/lib/types";

const listFrom = (value: FormDataEntryValue | null) =>
  String(value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const workEntrySchema = z.object({
  title: z.string().trim().max(120),
  company: z.string().trim().max(120),
  start_year: z.number().int().min(1900).max(2100).nullable(),
  end_year: z.number().int().min(1900).max(2100).nullable(),
});

// The form submits work history as a JSON array in a hidden field.
function workHistoryFrom(value: FormDataEntryValue | null): WorkEntry[] {
  if (typeof value !== "string" || value === "") return [];
  try {
    const raw: unknown = JSON.parse(value);
    const parsed = z.array(workEntrySchema).max(12).safeParse(raw);
    if (!parsed.success) return [];
    return parsed.data.filter((e) => e.title || e.company).slice(0, 12);
  } catch {
    return [];
  }
}

const profileSchema = z.object({
  full_name: z.string().trim().min(1, "Name is required"),
  grad_year: z.coerce.number().int().min(1900).max(2100),
  pronouns: z.string().trim().max(40),
  personal_email: z.union([z.literal(""), z.string().trim().email()]),
  phone_e164: z.union([z.literal(""), z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number")]),
  home_city: z.string().trim().min(1, "Home city is required"),
  current_city: z.string().trim().min(1, "Current city is required"),
  industry: z.string().trim(),
  company: z.string().trim(),
  role_title: z.string().trim(),
  linkedin_url: z.union([z.literal(""), z.string().trim().url()]),
  portfolio_url: z.union([z.literal(""), z.string().trim().url()]),
  availability_text: z.string().trim(),
});

const toNull = (s: string) => (s === "" ? null : s);

function readProfile(formData: FormData) {
  const parsed = profileSchema.safeParse({
    full_name: formData.get("full_name"),
    grad_year: formData.get("grad_year"),
    pronouns: formData.get("pronouns"),
    personal_email: formData.get("personal_email"),
    phone_e164: formData.get("phone_e164"),
    home_city: formData.get("home_city"),
    current_city: formData.get("current_city"),
    industry: formData.get("industry"),
    company: formData.get("company"),
    role_title: formData.get("role_title"),
    linkedin_url: formData.get("linkedin_url"),
    portfolio_url: formData.get("portfolio_url"),
    availability_text: formData.get("availability_text"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const p = parsed.data;
  return {
    row: {
      full_name: p.full_name,
      grad_year: p.grad_year,
      pronouns: toNull(p.pronouns),
      personal_email: toNull(p.personal_email),
      phone_e164: toNull(p.phone_e164),
      home_city: canonicalCity(p.home_city),
      current_city: canonicalCity(p.current_city),
      industry: toNull(p.industry),
      company: toNull(p.company),
      role_title: toNull(p.role_title),
      linkedin_url: toNull(p.linkedin_url),
      portfolio_url: toNull(p.portfolio_url),
      availability_text: toNull(p.availability_text),
      interests: listFrom(formData.get("interests")),
      networking_goals: listFrom(formData.get("networking_goals")),
      // Only written when the edit form submits it — keeps onboarding safe
      // if migration 0010 hasn't run yet.
      ...(formData.has("work_history")
        ? { work_history: workHistoryFrom(formData.get("work_history")) }
        : {}),
    },
  };
}

export type ProfileFormState = { error?: string; saved?: boolean };

export async function completeOnboarding(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const { supabase, user } = await requireUser();
  const parsed = readProfile(formData);
  if ("error" in parsed) return { error: parsed.error };

  const { data: profile, error } = await supabase
    .from("profiles")
    .insert({ ...parsed.row, user_id: user.id })
    .select("id")
    .single();
  if (error) return { error: error.message };

  const consents = CONSENT_KEYS.map((key) => ({
    profile_id: profile.id,
    key,
    granted: formData.get(`consent_${key}`) === "on",
  }));
  const { error: consentError } = await supabase.from("consents").insert(consents);
  if (consentError) return { error: consentError.message };

  // Optional profile photo — a photo failure shouldn't fail onboarding.
  const avatar = formData.get("avatar");
  if (avatar instanceof File && avatar.size > 0) {
    const path = `${profile.id}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, avatar, { upsert: true, contentType: "image/jpeg" });
    if (!uploadError) {
      await supabase
        .from("profiles")
        .update({ avatar_path: path })
        .eq("id", profile.id);
    }
  }

  redirect("/discover");
}

export async function updateProfile(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const { supabase, user } = await requireUser();
  const parsed = readProfile(formData);
  if ("error" in parsed) return { error: parsed.error };

  const before = await getMyProfile(supabase, user.id);
  const { error } = await supabase
    .from("profiles")
    .update(parsed.row)
    .eq("user_id", user.id);
  if (error) return { error: error.message };

  // A manual city change is a relocation — log it so detection stays
  // coherent (closes any stale open signals, e.g. the user's old city).
  if (
    before &&
    parsed.row.current_city &&
    parsed.row.current_city.toLowerCase() !== before.current_city.toLowerCase()
  ) {
    await confirmLocation({
      profile: { ...before, current_city: parsed.row.current_city },
      city: parsed.row.current_city,
      kind: "relocation",
      source: "manual",
    });
  }

  revalidatePath("/profile");
  return { saved: true };
}

export async function setConsent(key: ConsentKey, granted: boolean) {
  if (!CONSENT_KEYS.includes(key)) return { error: "Unknown consent key" };
  const { supabase, user } = await requireUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .eq("user_id", user.id)
    .single();
  if (!profile) return { error: "No profile found" };

  const { error } = await supabase.from("consents").upsert(
    { profile_id: profile.id, key, granted },
    { onConflict: "profile_id,key" },
  );
  if (error) return { error: error.message };
  return {};
}
