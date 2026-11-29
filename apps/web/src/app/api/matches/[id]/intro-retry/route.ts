import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { maybeSendIntro } from "@/lib/email/intros";

// Retry a failed intro email. Safe to call repeatedly: the unique match_id
// row plus the Resend idempotency key mean a retry can never double-send —
// a previously successful send returns 'skipped'.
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
    .select("initiator_id,counterpart_id")
    .eq("id", matchId)
    .maybeSingle();
  if (!m || (m.initiator_id !== profile.id && m.counterpart_id !== profile.id)) {
    return NextResponse.json({ error: "Not a participant." }, { status: 403 });
  }

  const result = await maybeSendIntro(matchId);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
