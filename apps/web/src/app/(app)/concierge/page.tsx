import { Suspense } from "react";
import { requireUser, getMyProfile } from "@/lib/auth";
import { getTravelContext } from "@/lib/location/lifecycle";
import {
  getConversationMessages,
  getOrCreateConciergeConversation,
} from "@/lib/concierge/store";
import { ConciergeChat, type ChatMessage } from "./chat";

async function ConciergeThread() {
  const { supabase, user } = await requireUser();
  const profile = await getMyProfile(supabase, user.id);
  if (!profile) return null; // AuthGate in the layout redirects

  const conversation = await getOrCreateConciergeConversation(profile.id);
  const [rows, travel] = await Promise.all([
    getConversationMessages(conversation.id, 100),
    getTravelContext(profile),
  ]);

  // Context panel data — counts come from the user's own RLS client so they
  // only reflect what the user is actually allowed to see.
  const city = travel.activeTrip?.city ?? profile.current_city;
  const [alumniCount, eventCount] = await Promise.all([
    supabase
      .from("directory_profiles")
      .select("id", { count: "exact", head: true })
      .neq("id", profile.id)
      .ilike("current_city", city),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .ilike("city", city)
      .gte("starts_at", new Date().toISOString()),
  ]);

  const messages: ChatMessage[] = rows.map((m) => ({
    id: String(m.id),
    sender: m.sender_type === "user" ? "user" : "concierge",
    body: m.body,
    at: m.created_at,
    meta: m.meta as ChatMessage["meta"],
  }));

  return (
    <ConciergeChat
      initialMessages={messages}
      firstName={profile.full_name.split(" ")[0]}
      city={city}
      userAvatar={{
        name: profile.full_name,
        url: profile.avatar_path ? `/api/avatar/${profile.id}` : null,
      }}
      context={{
        homeCity: profile.home_city,
        visiting: !!travel.activeTrip,
        trip: travel.activeTrip
          ? { since: travel.activeTrip.since, endsOn: travel.activeTrip.endsOn }
          : null,
        industry: profile.industry,
        company: profile.company,
        interests: profile.interests ?? [],
        alumniCount: alumniCount.count ?? 0,
        eventCount: eventCount.count ?? 0,
      }}
    />
  );
}

export default function ConciergePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-8">
          <div className="h-10 w-72 animate-pulse rounded bg-line-soft" />
          <div className="h-[50dvh] animate-pulse rounded-3xl bg-white/60" />
        </div>
      }
    >
      <ConciergeThread />
    </Suspense>
  );
}
