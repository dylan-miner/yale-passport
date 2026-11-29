import "server-only";
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEngagement } from "@/lib/concierge/store";
import { notify } from "@/lib/notifications";
import { notifyIntroBoth } from "./intros";
import { deliverableTo } from "./policy";
import type { IntroductionStatus, Match, Profile } from "@/lib/types";

const MODEL = process.env.CONCIERGE_MODEL ?? "gpt-4o-mini";
const EMAIL_MODE = process.env.EMAIL_MODE ?? "log";
const FROM = process.env.INTRO_FROM_EMAIL ?? "Passport Concierge <concierge@onboarding.resend.dev>";
const INBOUND_DOMAIN = process.env.INTRO_INBOUND_DOMAIN ?? "replies.passport.test";

// Inbound content is UNTRUSTED input: cap what reaches the model and never
// let it widen the concierge's scope beyond this introduction.
const MAX_INBOUND = 2000;
const MAX_REPLY = 1500;

const firstName = (p: Pick<Profile, "full_name">) => p.full_name.split(" ")[0];

export type InboundResult =
  | { ok: true; action: string }
  | { ok: false; message: string };

// Process one inbound email for an introduction thread. Caller (the webhook
// route) has already authenticated the delivery. Everything here is
// idempotent: provider_email_id is unique, so a redelivered webhook stops at
// the insert; replies_to_id is unique, so an inbound can trigger at most one
// concierge reply.
export async function processInboundEmail(args: {
  to: string[];
  from: string;
  subject: string;
  bodyText: string;
  providerEmailId: string;
}): Promise<InboundResult> {
  const supabase = createAdminClient();

  // Resolve the introduction by the reply-token address it was sent to.
  const token = args.to
    .map((t) => t.match(/intro\+([a-f0-9]+)@/i)?.[1])
    .find(Boolean);
  if (!token) return { ok: true, action: "ignored:no_token" };

  const { data: intro } = await supabase
    .from("introductions")
    .select("*")
    .eq("reply_token", token)
    .maybeSingle();
  if (!intro) return { ok: true, action: "ignored:unknown_thread" };

  const { data: m } = await supabase
    .from("matches")
    .select("*")
    .eq("id", intro.match_id)
    .single();
  if (!m) return { ok: true, action: "ignored:no_match" };
  const match = m as Match;

  const { data: people } = await supabase
    .from("profiles")
    .select("id,full_name,grad_year,current_city,personal_email,pronouns,is_synthetic")
    .in("id", [match.initiator_id, match.counterpart_id]);
  const a = people?.find((p) => p.id === match.initiator_id) as Profile | undefined;
  const b = people?.find((p) => p.id === match.counterpart_id) as Profile | undefined;
  if (!a || !b) return { ok: true, action: "ignored:no_participants" };

  // Sender validation: only the two participants' registered addresses may
  // write to this thread. Anything else is a spoof/forgery — drop silently.
  const from = args.from.trim().toLowerCase();
  const senderIsParticipant = [a.personal_email, b.personal_email]
    .filter(Boolean)
    .map((e) => e!.trim().toLowerCase())
    .includes(from);
  if (!senderIsParticipant) {
    await logEngagement("intro_inbound_rejected", null, {
      match: match.id,
      reason: "sender_not_participant",
    });
    return { ok: true, action: "ignored:sender_not_participant" };
  }
  const sender = from === a.personal_email!.toLowerCase() ? a : b;
  const other = sender.id === a.id ? b : a;

  // Dedupe: insert the message; a redelivered webhook loses the insert and
  // we stop before any side effects.
  const body = (args.bodyText ?? "").slice(0, MAX_INBOUND);
  const { data: stored, error: insertErr } = await supabase
    .from("intro_messages")
    .insert({
      introduction_id: intro.id,
      provider_email_id: args.providerEmailId,
      direction: "inbound",
      from_email: from,
      subject: args.subject?.slice(0, 200) ?? null,
      body_text: body,
    })
    .select("id")
    .single();
  if (insertErr || !stored) {
    return { ok: true, action: "ignored:duplicate_delivery" };
  }

  // First participant reply advances the thread.
  if (["sent", "simulated"].includes(intro.status)) {
    await supabase
      .from("introductions")
      .update({ status: "replied" })
      .eq("id", intro.id)
      .in("status", ["sent", "simulated"]);
    await notify(other.id, {
      type: "intro_reply",
      title: `${firstName(sender)} replied to your intro`,
      body: "The conversation is moving — keep it going over email.",
      link: "/connect",
      matchId: match.id,
    });
    await logEngagement("intro_reply_received", null, { match: match.id });
  }

  // Classify what this reply means for the concierge. Untrusted content is
  // clearly delimited; the model may only pick a label, never new facts.
  let classification: "participant_conversation" | "concierge_request" | "meeting_planned" =
    "participant_conversation";
  try {
    const { text } = await generateText({
      model: openai(MODEL),
      system:
        "Classify an email reply between two alumni whose introduction you facilitated. " +
        "Labels: participant_conversation (alums talking to each other — concierge should stay out), " +
        "concierge_request (explicitly asks the concierge for help, e.g. scheduling or questions about Passport), " +
        "meeting_planned (they agreed on a concrete meeting time/place). " +
        "Reply with ONLY the label.",
      prompt: `<inbound_reply>\n${body}\n</inbound_reply>`,
    });
    const label = text.trim().toLowerCase();
    if (label === "concierge_request" || label === "meeting_planned") {
      classification = label;
    }
  } catch (err) {
    console.error("inbound classification failed:", err);
  }
  await supabase
    .from("intro_messages")
    .update({ classification })
    .eq("id", stored.id);

  if (classification === "meeting_planned") {
    const { data: updated } = await supabase
      .from("introductions")
      .update({ status: "meeting_arranged" })
      .eq("id", intro.id)
      .in("status", ["sent", "simulated", "replied"])
      .select("id");
    if (updated?.length) {
      await notifyIntroBoth(match, "meeting_arranged",
        "Looks like a meeting is taking shape",
        "I saw plans coming together in your intro thread — confirm it on Connect once you've met.");
      await logEngagement("meeting_scheduled", null, { match: match.id });
    }
    return { ok: true, action: "meeting_arranged" };
  }

  if (classification === "concierge_request") {
    return await conciergeReply({
      supabase,
      intro,
      match,
      sender,
      other,
      inboundId: stored.id,
      inboundBody: body,
    });
  }

  return { ok: true, action: "stored:participant_conversation" };
}

// Concierge replies inside the intro thread — scoped to this introduction,
// at most once per inbound message (unique replies_to_id).
async function conciergeReply(args: {
  supabase: ReturnType<typeof createAdminClient>;
  intro: { id: string; reply_token: string };
  match: Match;
  sender: Pick<Profile, "id" | "full_name" | "personal_email" | "pronouns" | "is_synthetic">;
  other: Pick<Profile, "id" | "full_name" | "personal_email" | "pronouns" | "is_synthetic">;
  inboundId: number;
  inboundBody: string;
}): Promise<InboundResult> {
  const { supabase, intro, match, sender, other, inboundId, inboundBody } = args;

  let reply = "";
  try {
    const { text } = await generateText({
      model: openai(MODEL),
      system:
        "You are the Passport concierge replying inside an email introduction between two alumni. " +
        "Answer their request briefly (under 120 words), help coordinate scheduling if asked, " +
        "and never share data beyond what this introduction already contains. Plain text. " +
        'Sign off "— The Passport concierge", never a placeholder like [Your Name].',
      prompt:
        `Alumni: ${sender.full_name} (pronouns: ${sender.pronouns ?? "they/them"}) and ${other.full_name} (pronouns: ${other.pronouns ?? "they/them"}).\n` +
        `Their message to you:\n<inbound>\n${inboundBody}\n</inbound>\n` +
        `Write your reply (body only).`,
    });
    reply = text
      .trim()
      .replace(/\[(your\s)?name\]/gi, "The Passport concierge")
      .slice(0, MAX_REPLY);
  } catch (err) {
    console.error("concierge reply draft failed:", err);
    reply =
      "Happy to help — reply with a couple of times that work for both of you and I'll suggest a spot.";
  }

  // Real send only to policy-allowed recipients (synthetic alums never get
  // mail); otherwise store a simulated outbound row so the dedupe guarantee
  // is identical either way.
  let providerId = `sim-inbound-${inboundId}`;
  const to = deliverableTo([sender, other]);
  if (EMAIL_MODE === "send" && process.env.RESEND_API_KEY && to.length > 0) {
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const { data } = await resend.emails.send(
        {
          from: FROM,
          to,
          replyTo: `intro+${intro.reply_token}@${INBOUND_DOMAIN}`,
          subject: "Re: your Passport introduction",
          text: reply,
        },
        { idempotencyKey: `concierge-reply-${inboundId}` },
      );
      providerId = data?.id ?? providerId;
    } catch (err) {
      console.error("concierge reply send failed:", err);
      await logEngagement("intro_concierge_reply_failed", null, { match: match.id });
      return { ok: false, message: "reply send failed" };
    }
  } else if (EMAIL_MODE === "log") {
    console.log(`[email:simulated] concierge reply match=${match.id}\n${reply}`);
  }

  const { error } = await supabase.from("intro_messages").insert({
    introduction_id: intro.id,
    provider_email_id: providerId,
    direction: "outbound",
    from_email: FROM.match(/<(.+)>/)?.[1] ?? FROM,
    subject: "Re: your Passport introduction",
    body_text: reply,
    replies_to_id: inboundId,
  });
  if (error) {
    // Lost the replies_to_id race — another delivery already answered.
    return { ok: true, action: "stored:reply_deduped" };
  }
  await notifyIntroBoth(match, "intro_reply",
    "I jumped into your intro thread",
    "One of you asked me something — I replied on the email thread.");
  await logEngagement("intro_concierge_reply", null, { match: match.id });
  return { ok: true, action: "concierge_replied" };
}

// Lifecycle marker — flip from scheduling to arranged when the concierge
// itself helped broker the plan.
export async function markMeetingArranged(introId: string): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("introductions")
    .update({ status: "meeting_arranged" satisfies IntroductionStatus })
    .eq("id", introId)
    .in("status", ["sent", "simulated", "replied"]);
}
