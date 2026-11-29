import { Suspense } from "react";
import { requireUser, getMyProfile } from "@/lib/auth";
import { getMatchesForProfile } from "@/lib/matching";
import { getTravelContext } from "@/lib/location/lifecycle";
import { DiscoverView, type DiscoverData } from "./discover-view";

async function DiscoverData() {
  const { supabase, user } = await requireUser();
  const profile = await getMyProfile(supabase, user.id);
  if (!profile) return null;

  // Reads go through the user's own RLS client — directory_profiles already
  // enforces directory_visibility consent inside the view.
  const [alumni, events, resources, matches] = await Promise.all([
    supabase
      .from("directory_profiles")
      .select("*")
      .neq("id", profile.id)
      .order("full_name"),
    supabase
      .from("events")
      .select("*")
      .gte("starts_at", new Date().toISOString())
      // Real YAA listings before synthetic seed events, then chronological.
      .order("source", { ascending: false })
      .order("starts_at"),
    supabase.from("city_resources").select("*").order("name"),
    getMatchesForProfile(profile.id),
  ]);

  const matchByCounterpart = new Map(
    matches.map((m) => [
      m.initiator_id === profile.id ? m.counterpart_id : m.initiator_id,
      m.status,
    ]),
  );

  const ctx = await getTravelContext(profile);

  const data: DiscoverData = {
    me: {
      id: profile.id,
      city: profile.current_city,
      home_city: profile.home_city,
      industry: profile.industry,
      interests: profile.interests,
      networking_goals: profile.networking_goals,
    },
    activeTrip: ctx.activeTrip,
    alumni: (alumni.data ?? []).map((a) => ({
      ...a,
      avatar_url: a.avatar_path ? `/api/avatar/${a.id}` : null,
    })),
    events: events.data ?? [],
    resources: resources.data ?? [],
    matchStatus: Object.fromEntries(matchByCounterpart),
  };

  return <DiscoverView data={data} />;
}

export default function DiscoverPage() {
  return (
    <Suspense
      fallback={
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
          <div className="flex flex-col gap-10">
            <div className="h-52 animate-pulse rounded-3xl bg-yale-night/80 md:h-80" />
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 animate-pulse rounded-2xl border border-line-soft bg-white"
                />
              ))}
            </div>
          </div>
          <div className="mt-10 flex flex-col gap-4 lg:mt-0">
            <div className="h-40 animate-pulse rounded-2xl border border-line-soft bg-white" />
            <div className="h-32 animate-pulse rounded-2xl border border-line-soft bg-white" />
          </div>
        </div>
      }
    >
      <DiscoverData />
    </Suspense>
  );
}
