import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionProfile } from "@/lib/auth";
import { draftIntro } from "@/lib/matching";

// Preview the note the counterpart will see, before the request is sent.
// Nothing is written: the requester edits the draft and POSTs it to
// /api/matches as `note`.
const schema = z.object({
  alumni_id: z.string().uuid(),
  instructions: z.string().max(500).optional(),
  previous: z.string().max(1000).optional(),
});

export async function POST(request: Request) {
  const profile = await getSessionProfile();
  if (!profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = await draftIntro({
    initiator: profile,
    alumniId: parsed.data.alumni_id,
    instructions: parsed.data.instructions,
    previous: parsed.data.previous,
  });
  if (!result.ok) return NextResponse.json(result, { status: 409 });
  return NextResponse.json({ ok: true, pitch: result.pitch });
}
