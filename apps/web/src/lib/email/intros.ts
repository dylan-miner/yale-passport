import "server-only";
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEngagement } from "@/lib/concierge/store";
import { notify } from "@/lib/notifications";
import { introSendDecision, recipientPolicy } from "./policy";
import type { Match, Profile } from "@/lib/types";

const MODEL = process.env.CONCIERGE_MODEL ?? "gpt-4o-mini";
const EMAIL_MODE = process.env.EMAIL_MODE ?? "log"; // 'log' = simulated, 'send' = real
const FROM = process.env.INTRO_FROM_EMAIL ?? "Passport Concierge <concierge@onboarding.resend.dev>";
const INBOUND_DOMAIN = process.env.INTRO_INBOUND_DOMAIN ?? "replies.passport.test";

const MAX_BODY = 4000;

const firstName = (p: Pick<Profile, "full_name">) => p.full_name.split(" ")[0];

// ---------- compose (verified data only, like the location composer) ----------

function templateIntro(a: Profile, b: Profile) {
  return {
    subject: `Introduction: ${a.full_name} ↔ ${b.full_name}`,
    body: [
      `Hi ${firstName(a)} and ${firstName(b)},`,
      ``,
      // match_reason is now the requester's pitch to the counterpart — a
      // paragraph, so it no longer fits inline here.
      `I'm the Passport concierge — you both asked me to connect you.`,
      ``,
      `${a.full_name} (Yale '${String(a.grad_year).slice(-2)}) — ${
        [a.role_title, a.company].filter(Boolean).join(" at ") || a.industry || "alum"
      }, based in ${a.current_city ?? "—"}.`,
      `${b.full_name} (Yale '${String(b.grad_year).slice(-2)}) — ${
        [b.role_title, b.company].filter(Boolean).join(" at ") || b.industry || "alum"
      }, based in ${b.current_city ?? "—"}.`,
      ``,
      `Reply all to say hello — I stay copied and can help find a time or place if you'd like.`,
      ``,
      `— The Passport concierge`,
    ].join("\n"),
  };
}

async function composeIntro(
  a: Profile,
  b: Profile,
  match: Match,
): Promise<{ subject: string; body: string }> {
  const fallback = templateIntro(a, b);
  try {
    const { text } = await generateText({
      model: openai(MODEL),
      system:
        "You write warm, concise introduction emails for an alumni network concierge. " +
        "Use ONLY the facts provided — never invent roles, companies, or shared history. " +
        "Use each person's stated pronouns; when pronouns is null use they/them — never guess from a name. " +
        "Plain text only. End by inviting them to reply-all, noting the concierge stays copied and can help coordinate a meeting. " +
        'Sign off exactly: "Best,\nThe Passport concierge" — never a placeholder like [Your Name].',
      prompt:
        `Write the intro email.\n` +
        `Facts:\n${JSON.stringify({
          a: { name: a.full_name, year: a.grad_year, pronouns: a.pronouns, role: a.role_title, company: a.company, industry: a.industry, city: a.current_city, interests: a.interests, goals: a.networking_goals },
          b: { name: b.full_name, year: b.grad_year, pronouns: b.pronouns, role: b.role_title, company: b.company, industry: b.industry, city: b.current_city, interests: b.interests, goals: b.networking_goals },
          shared: match.shared_interests,
          // How the concierge pitched the requester to the other person.
          request_note: match.match_reason,
        })}\n` +
        `Format: first line "Subject: <subject>", blank line, then the body.`,
    });
    const m = text.match(/^\s*Subject:\s*(.+?)\n\s*\n([\s\S]+)$/i);
    if (!m || m[2].trim().length < 40) return fallback;
    // Never let a placeholder sign-off leak through — replace or append ours.
    let body = m[2].trim();
    body = body.replace(/\[(your\s)?name\]/gi, "The Passport concierge");
    if (!/passport concierge/i.test(body.split("\n").slice(-3).join("\n"))) {
      body += "\n\nBest,\nThe Passport concierge";
    }
    return {
      subject: m[1].trim().slice(0, 140),
      body: body.slice(0, MAX_BODY),
    };
  } catch (err) {
    console.error("intro compose failed:", err);
    return fallback;
  }
}

// ---------- notify both participants ----------

async function notifyBoth(
  match: Match,
  type: string,
  title: string,
  body: string,
) {
  await notify(match.initiator_id, { type, title, body, matchId: match.id });
  await notify(match.counterpart_id, { type, title, body, matchId: match.id });
}

export { notifyBoth as notifyIntroBoth };

// ---------- send ----------

export type SendIntroOutcome =
  | { ok: true; status: "sent" | "simulated"; introductionId: string }
  | { ok: true; status: "skipped"; reason: string }
  | { ok: false; message: string };

// Idempotent: unique match_id row + Resend idempotency key. Safe to call
// repeatedly — a 'sent'/'simulated' intro is never sent twice, a 'send_failed'
// one retries with the SAME provider key so a half-completed first attempt
// can't double-send.
export async function maybeSendIntro(matchId: string): Promise<SendIntroOutcome> {
  const supabase = createAdminClient();

  const { data: m } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();
  if (!m) return { ok: false, message: "Match not found." };
  const match = m as Match;
  if (match.status !== "mutual") {
    return { ok: true, status: "skipped", reason: "not mutual" };
  }

  // Claim the intro row; ignoreDuplicates means only the first caller wins.
  await supabase
    .from("introductions")
    .upsert(
      { match_id: matchId, idempotency_key: `intro-${matchId}` },
      { onConflict: "match_id", ignoreDuplicates: true },
    );

  const { data: row } = await supabase
    .from("introductions")
    .select("*")
    .eq("match_id", matchId)
    .single();
  if (!row) return { ok: false, message: "Could not create introduction." };
  if (["sent", "simulated", "replied", "meeting_arranged", "meeting_confirmed"].includes(row.status)) {
    return { ok: true, status: "skipped", reason: `already ${row.status}` };
  }

  // Recheck consent immediately before sending: dual per-match grant AND
  // dual global email_intros consent, fresh from the DB.
  const { data: consentRows } = await supabase
    .from("consents")
    .select("profile_id, granted")
    .in("profile_id", [match.initiator_id, match.counterpart_id])
    .eq("key", "email_intros");
  const globalOk = (pid: string) =>
    consentRows?.some((c) => c.profile_id === pid && c.granted) ?? false;

  const dualConsent =
    match.initiator_email_consent === "granted" &&
    match.counterpart_email_consent === "granted" &&
    globalOk(match.initiator_id) &&
    globalOk(match.counterpart_id);
  if (!dualConsent) {
    return { ok: true, status: "skipped", reason: "email consent incomplete" };
  }

  const { data: people } = await supabase
    .from("profiles")
    .select("*")
    .in("id", [match.initiator_id, match.counterpart_id]);
  const a = people?.find((p) => p.id === match.initiator_id) as Profile | undefined;
  const b = people?.find((p) => p.id === match.counterpart_id) as Profile | undefined;
  if (!a?.personal_email || !b?.personal_email) {
    return { ok: true, status: "skipped", reason: "missing recipient email" };
  }

  const { subject, body } = await composeIntro(a, b, match);
  const replyTo = `intro+${row.reply_token}@${INBOUND_DOMAIN}`;
  const decision = introSendDecision(a, b);

  if (decision === "simulate") {
    // Simulated: full pipeline, no provider call, separate metric.
    await supabase
      .from("introductions")
      .update({ status: "simulated", subject, body_text: body, sent_at: new Date().toISOString() })
      .eq("id", row.id)
      .in("status", ["pending", "send_failed"]);
    if (EMAIL_MODE === "log") {
      console.log(
        `[email:simulated] match=${matchId}\nTo: ${a.personal_email}, ${b.personal_email}\nReply-To: ${replyTo}\nSubject: ${subject}\n\n${body}`,
      );
    }
    await notifyBoth(match, "intro_email_sent",
      "Your introduction is on its way",
      `I emailed ${firstName(a)} and ${firstName(b)} their intro — check your inbox and reply all.`);
    await logEngagement("intro_email_simulated", null, { match: matchId });
    return { ok: true, status: "simulated", introductionId: row.id };
  }

  // Real send path. 'joint' → genuine email to both approved users.
  // 'demo' → mixed intro: a clearly labeled demo goes ONLY to the approved
  // real recipient — the synthetic counterpart is never emailed.
  const demo = decision === "demo";
  const realRecipient = (demo
    ? [a, b].find((p) => recipientPolicy(p) === "deliverable")
    : null) as Profile | undefined;
  const to = demo ? [realRecipient!.personal_email!] : [a.personal_email!, b.personal_email!];
  const demoBanner = demo
    ? `DEMO — this is a live-delivery test of a Passport introduction.\n${realRecipient!.full_name.split(" ")[0]}, your counterpart here is a synthetic demo alum — the intro below is what both of you would receive.\n\n---\n\n`
    : "";
  const demoSubject = demo ? `[DEMO] ${subject}` : subject;
  const demoBody = demoBanner + body;

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send(
      { from: FROM, to, replyTo, subject: demoSubject, text: demoBody },
      { idempotencyKey: row.idempotency_key ?? `intro-${matchId}` },
    );
    if (error) throw new Error(error.message);

    await supabase
      .from("introductions")
      .update({
        status: "sent",
        provider_email_id: data?.id ?? null,
        subject: demoSubject,
        body_text: demoBody,
        sent_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .in("status", ["pending", "send_failed"]);
    await notifyBoth(match, "intro_email_sent",
      "Your introduction is on its way",
      `I emailed ${firstName(a)} and ${firstName(b)} their intro — check your inbox and reply all.`);
    await logEngagement(demo ? "intro_email_demo_sent" : "intro_email_sent", null, {
      match: matchId,
      mode: demo ? "demo" : "joint",
    });
    return { ok: true, status: "sent", introductionId: row.id };
  } catch (err) {
    await supabase
      .from("introductions")
      .update({ status: "send_failed", subject, body_text: body })
      .eq("id", row.id);
    await notifyBoth(match, "intro_send_failed",
      "The intro email didn't go through",
      `I couldn't send the email intro — you still have each other's details on the Connect tab.`);
    await logEngagement("intro_email_failed", null, {
      match: matchId,
      error: err instanceof Error ? err.message.slice(0, 200) : "unknown",
    });
    return { ok: false, message: err instanceof Error ? err.message : "send failed" };
  }
}
