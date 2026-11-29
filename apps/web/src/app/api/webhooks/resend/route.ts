import { NextResponse } from "next/server";
import { Webhook } from "svix";
import { Resend } from "resend";
import { processInboundEmail } from "@/lib/email/inbound";

// Resend inbound webhook. Every request must carry a valid svix signature;
// the email body is fetched separately (webhooks carry metadata only). In
// EMAIL_MODE=log a `dev_body` field is honored instead of the fetch so smoke
// tests can exercise the real signature path without a Resend account.

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const payload = await request.text();
  try {
    const wh = new Webhook(secret);
    wh.verify(payload, {
      "svix-id": request.headers.get("svix-id") ?? "",
      "svix-timestamp": request.headers.get("svix-timestamp") ?? "",
      "svix-signature": request.headers.get("svix-signature") ?? "",
    });
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  const event = JSON.parse(payload) as {
    type?: string;
    data?: Record<string, unknown>;
  };

  if (event.type !== "email.received") {
    return NextResponse.json({ ok: true, action: "ignored:type" });
  }
  const d = event.data ?? {};
  const to = Array.isArray(d.to) ? (d.to as string[]) : [];
  const providerEmailId = (d.email_id as string) ?? crypto.randomUUID();

  let bodyText = "";
  if (process.env.EMAIL_MODE === "log" && typeof d.dev_body === "string") {
    bodyText = d.dev_body; // dev seam — never honored in send mode
  } else if (process.env.RESEND_API_KEY) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const { data } = await resend.emails.receiving.get(
        providerEmailId,
      );
      bodyText = data?.text ?? data?.html ?? "";
    } catch {
      return NextResponse.json({ error: "could not fetch email" }, { status: 502 });
    }
  }

  const result = await processInboundEmail({
    to,
    from: (d.from as string) ?? "",
    subject: (d.subject as string) ?? "",
    bodyText,
    providerEmailId,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
