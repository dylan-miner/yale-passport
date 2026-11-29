import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionProfile } from "@/lib/auth";

// Serves an avatar image: looks up the profile's storage path, then signs a
// short-lived URL with the *session* client — the avatars_read storage
// policy decides access (self / directory-visible / match participant).
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ profileId: string }> },
) {
  const { profileId } = await ctx.params;
  const me = await getSessionProfile();
  if (!me) return new NextResponse("Unauthorized", { status: 401 });

  const admin = createAdminClient();
  const { data: target } = await admin
    .from("profiles")
    .select("avatar_path")
    .eq("id", profileId)
    .maybeSingle();
  if (!target?.avatar_path) {
    return new NextResponse("Not found", { status: 404 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("avatars")
    .createSignedUrl(target.avatar_path, 60);
  if (error || !data?.signedUrl) {
    return new NextResponse("Not found", { status: 404 });
  }

  return NextResponse.redirect(data.signedUrl);
}
