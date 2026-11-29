import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Notification } from "@/lib/types";

// In-app notifications — written by server flows only (service role),
// read by the owner via RLS. Actionable events (intro requests, mutual
// matches, email-intro outcomes, meeting updates) surface here; ambient
// concierge chatter stays in the concierge thread.

export async function notify(
  profileId: string,
  n: {
    type: string;
    title: string;
    body?: string;
    link?: string;
    matchId?: string;
  },
): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("notifications").insert({
    profile_id: profileId,
    type: n.type,
    title: n.title,
    body: n.body ?? "",
    link: n.link ?? "/connect",
    match_id: n.matchId ?? null,
  });
  if (error) console.error("notify failed:", n.type, error.message);
}

export async function getUnreadCount(profileId: string): Promise<number> {
  const supabase = createAdminClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId)
    .is("read_at", null);
  return count ?? 0;
}

export async function listNotifications(
  profileId: string,
  limit = 50,
): Promise<Notification[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("notifications")
    .select("*")
    .eq("profile_id", profileId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as Notification[];
}

export async function markRead(
  profileId: string,
  id?: string,
): Promise<void> {
  const supabase = createAdminClient();
  let q = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("profile_id", profileId)
    .is("read_at", null);
  if (id) q = q.eq("id", id);
  await q;
}
