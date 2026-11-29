import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { maybeSendIntro } from "@/lib/email/intros";

// Grant this participant's per-match email consent after the match exists —
// covers concierge-initiated requests, where there is no consent checkbox.
// Sending fires inside maybeSendIntro only once BOTH sides have granted.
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
    .select("initiator_id,counterpart_id,status")
    .eq("id", matchId)
    .maybeSingle();
  if (!m || (m.initiator_id !== profile.id && m.counterpart_id !== profile.id)) {
    return NextResponse.json({ error: "Not a participant." }, { status: 403 });
  }

  const col =
    m.initiator_id === profile.id
      ? "initiator_email_consent"
      : "counterpart_email_consent";
  const { error } = await supabase
    .from("matches")
    .update({ [col]: "granted" })
    .eq("id", matchId);
  if (error) {
    return NextResponse.json({ message: error.message }, { status: 500 });
  }

  if (m.status === "mutual") {
    await maybeSendIntro(matchId);
  }
  return NextResponse.json({ ok: true });
}
