import { connection, NextResponse } from "next/server";
import { syncYaaEvents, syncClubEvents } from "@/lib/yaa/sync";

// Daily Vercel cron (see vercel.json). Vercel signs cron calls with
// CRON_SECRET in the Authorization header.
export async function GET(request: Request) {
  await connection(); // dynamic-only route — never prerendered
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  try {
    const result = await syncYaaEvents();
    const clubs = await syncClubEvents();
    return NextResponse.json({ ok: true, ...result, clubs });
  } catch (err) {
    console.error("events sync failed:", err);
    return NextResponse.json({ ok: false, error: "sync failed" }, { status: 500 });
  }
}
