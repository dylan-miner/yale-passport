import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMatchesForProfile, requestIntro } from "@/lib/matching";
import { PITCH_MAX } from "@/lib/matching/pitch";

const postSchema = z.object({
  alumni_id: z.string().uuid(),
  // Per-match email consent, granted at request time. Only an explicit true
  // counts — the email intro sends only if both sides grant.
  email_consent: z.boolean().optional(),
  // The note the counterpart reads, as previewed/edited by the requester
  // (see /api/matches/draft). Generated server-side when omitted.
  note: z.string().trim().min(1).max(PITCH_MAX).optional(),
});

export async function GET() {
  const profile = await getSessionProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const matches = await getMatchesForProfile(profile.id);

  // Contact release goes through get_match_contact with the USER's own client —
  // the DB itself enforces mutual status + participation via auth.uid().
  const supabase = await createClient();
  const withContact = await Promise.all(
    matches.map(async (m) => {
      if (m.status !== "mutual") return { ...m, contact: null };
      const { data } = await supabase.rpc("get_match_contact", {
        p_match_id: m.id,
      });
      return { ...m, contact: (data?.[0] ?? null) as MatchContact | null };
    }),
  );

  return NextResponse.json({
    profile_id: profile.id,
    matches: withContact,
  });
}

type MatchContact = {
  full_name: string;
  personal_email: string | null;
  phone_e164: string | null;
  linkedin_url: string | null;
};

export async function POST(request: Request) {
  const profile = await getSessionProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await requestIntro({
    initiator: profile,
    alumniId: parsed.data.alumni_id,
    channel: "app",
    emailConsent: parsed.data.email_consent === true,
    note: parsed.data.note,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
