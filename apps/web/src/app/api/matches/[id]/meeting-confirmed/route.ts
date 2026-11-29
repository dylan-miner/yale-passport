import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEngagement } from "@/lib/concierge/store";
import { notify } from "@/lib/notifications";

// Participant confirms "we met" — works whether or not the concierge ever
// observed a scheduling conversation. Each side confirms independently;
// the meeting is recorded as completed only once BOTH have confirmed.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const profile = await getSessionProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id: matchId } = await params;
  const supabase = createAdminClient();

  const { data: m } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .maybeSingle();
  if (!m || (m.initiator_id !== profile.id && m.counterpart_id !== profile.id)) {
    return NextResponse.json({ error: "Not a participant." }, { status: 403 });
  }

  const { data: intro } = await supabase
    .from("introductions")
    .select("*")
    .eq("match_id", matchId)
    .maybeSingle();
  if (!intro || !["sent", "simulated", "replied", "meeting_arranged", "meeting_confirmed"].includes(intro.status)) {
    return NextResponse.json(
      { ok: false, message: "No introduction in progress for this match." },
      { status: 409 },
    );
  }

  const flagColumn =
    profile.id === m.initiator_id ? "initiator_met_at" : "counterpart_met_at";
  if (intro[flagColumn]) {
    return NextResponse.json({ ok: true, status: intro.status, already: true });
  }

  const now = new Date().toISOString();
  const otherMet = profile.id === m.initiator_id
    ? intro.counterpart_met_at
    : intro.initiator_met_at;
  const bothMet = Boolean(otherMet);

  const { error } = await supabase
    .from("introductions")
    .update({
      [flagColumn]: now,
      ...(bothMet ? { status: "meeting_confirmed" } : {}),
    })
    .eq("id", intro.id)
    .is(flagColumn, null); // dedupe concurrent confirms
  if (error) {
    return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }

  const otherId = m.initiator_id === profile.id ? m.counterpart_id : m.initiator_id;
  const first = profile.full_name.split(" ")[0];

  if (bothMet) {
    await notify(otherId, {
      type: "meeting_confirmed",
      title: `${first} confirmed you met`,
      body: "Marked as a completed meeting — nice work.",
      link: "/connect",
      matchId,
    });
    await notify(profile.id, {
      type: "meeting_confirmed",
      title: "Meeting confirmed by both of you",
      body: "Marked as a completed meeting — nice work.",
      link: "/connect",
      matchId,
    });
    // One completion event per introduction — only fires on the transition
    // to meeting_confirmed, never per individual confirm.
    await logEngagement("meeting_completed", null, { match: matchId });
  } else {
    await notify(otherId, {
      type: "meeting_confirmed",
      title: `${first} says you met — confirm?`,
      body: "Confirm on Connect to close the loop.",
      link: "/connect",
      matchId,
    });
    await logEngagement("meeting_confirmed_one_side", profile.id, { match: matchId });
  }

  return NextResponse.json({
    ok: true,
    status: bothMet ? "meeting_confirmed" : intro.status,
    awaiting_other: !bothMet,
  });
}
