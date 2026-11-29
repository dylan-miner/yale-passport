// M7 smoke: in-app notifications + email introductions.
// Exercises: dual-consent intro send (simulated in EMAIL_MODE=log), real vs
// simulated metrics, send idempotency, inbound webhook signature/dedupe/
// spoof protection, and the individual→mutual meeting confirmation path.
// Non-destructive: uses synthetic counterparts, cleans up what it creates.

process.loadEnvFile(".env.local");

import crypto from "node:crypto";
import {
  APP_URL,
  adminClient,
  signInDemo,
  check,
  finish,
} from "./e2e-helpers";
import {
  introSendDecision,
  recipientPolicy,
  deliverableTo,
} from "../src/lib/email/policy";

const admin = adminClient();
let cookieHeader = "";
let userClient: Awaited<ReturnType<typeof signInDemo>>["userClient"];

const post = (path: string, body: unknown, auth = true) =>
  fetch(`${APP_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Cookie: cookieHeader } : {}),
    },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));

const get = (path: string) =>
  fetch(`${APP_URL}${path}`, { headers: { Cookie: cookieHeader } });

// Sign a webhook payload exactly like Resend/svix does.
function signWebhook(payload: string, secret: string) {
  const id = `msg_${crypto.randomBytes(8).toString("hex")}`;
  const ts = Math.floor(Date.now() / 1000).toString();
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const sig = crypto
    .createHmac("sha256", key)
    .update(`${id}.${ts}.${payload}`)
    .digest("base64");
  return {
    "svix-id": id,
    "svix-timestamp": ts,
    "svix-signature": `v1,${sig}`,
  };
}

async function postWebhook(payload: object, sign = true) {
  const raw = JSON.stringify(payload);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (sign) Object.assign(headers, signWebhook(raw, process.env.RESEND_WEBHOOK_SECRET!));
  return fetch(`${APP_URL}/api/webhooks/resend`, {
    method: "POST",
    headers,
    body: raw,
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));
}

const emailReceived = (to: string, from: string, body: string, emailId?: string) => ({
  type: "email.received",
  data: {
    email_id: emailId ?? `evt_${crypto.randomBytes(8).toString("hex")}`,
    from,
    to: [to],
    subject: "Re: your Passport introduction",
    dev_body: body,
  },
});

async function main() {
  ({ cookieHeader, userClient } = await signInDemo());

  const { data: sam } = await admin
    .from("profiles")
    .select("id,full_name,personal_email")
    .eq("personal_email", "demo@passport.yale")
    .single();
  if (!sam) throw new Error("Demo profile not found — run npm run seed");

  // Two unmatched synthetic counterparts: one fully consented, one whose
  // global email_intros we can flip off for the consent-off case.
  const { data: samMatches } = await admin
    .from("matches")
    .select("initiator_id,counterpart_id")
    .or(`initiator_id.eq.${sam.id},counterpart_id.eq.${sam.id}`);
  const used = new Set((samMatches ?? []).flatMap((m) => [m.initiator_id, m.counterpart_id]));
  const { data: candidates } = await admin
    .from("profiles")
    .select("id,full_name,personal_email")
    .eq("is_synthetic", true)
    .neq("id", sam.id);
  const free = (candidates ?? []).filter((c) => !used.has(c.id));
  if (free.length < 2) throw new Error("Need ≥2 unmatched synthetic alums — reseed");
  const [cp1, cp2] = free;
  console.log(`Counterparts: ${cp1.full_name} (happy path), ${cp2.full_name} (consent-off)\n`);

  const cleanup: Array<() => Promise<void>> = [];
  const createdMatches: string[] = [];

  // ---------- unauth ----------
  check("unauth POST /api/matches → 401", (await post("/api/matches", { alumni_id: cp1.id }, false)).status === 401);
  check("unauth webhook without signature → 401", (await postWebhook(emailReceived("x", "y", "z"), false)).status === 401);

  // ---------- happy path: request + grant → mutual → simulated send ----------
  let r = await post("/api/matches", { alumni_id: cp1.id, email_consent: true });
  check("request with email consent → ok", r.status === 200 && r.data.ok === true);
  const matchId = r.data.match?.id as string;
  createdMatches.push(matchId);
  cleanup.push(async () => {
    await admin.from("matches").delete().eq("id", matchId);
  });

  const { data: m1 } = await admin.from("matches").select("initiator_email_consent").eq("id", matchId).single();
  check("initiator_email_consent recorded as granted", m1?.initiator_email_consent === "granted");

  const { count: cpNotifBefore } = await admin
    .from("notifications").select("id", { count: "exact", head: true })
    .eq("profile_id", cp1.id).eq("type", "intro_request").eq("match_id", matchId);
  check("counterpart got intro_request notification", (cpNotifBefore ?? 0) === 1);

  r = await post(`/api/matches/${matchId}/simulate`, { decision: "accept", email_consent: true });
  check("simulate accept → mutual", r.status === 200 && r.data.mutual === true);

  // introductions row + simulated send
  await new Promise((r) => setTimeout(r, 300));
  const { data: intro } = await admin
    .from("introductions").select("*").eq("match_id", matchId).single();
  check("introductions row created", !!intro);
  check("intro is simulated (EMAIL_MODE=log)", intro?.status === "simulated", `status=${intro?.status}`);

  const { data: evts } = await admin
    .from("engagement_events").select("type").eq("meta->>match", matchId);
  const types = (evts ?? []).map((e) => e.type);
  check("simulated metric logged (intro_email_simulated)", types.includes("intro_email_simulated"));
  check("real-send metric NOT logged", !types.includes("intro_email_sent"));
  check("match_mutual metric present", types.includes("match_mutual"));

  const { count: sentNotifs } = await admin
    .from("notifications").select("id", { count: "exact", head: true })
    .eq("type", "intro_email_sent").eq("match_id", matchId);
  check("both notified of intro email", (sentNotifs ?? 0) === 2, `count=${sentNotifs}`);

  // contact release via user-scoped RPC — dual consent ⇒ email visible
  const { data: contact } = await userClient.rpc("get_match_contact", { p_match_id: matchId });
  check("email released under dual consent", contact?.[0]?.personal_email === cp1.personal_email);

  // ---------- idempotent resend ----------
  r = await post(`/api/matches/${matchId}/intro-retry`, {});
  check("retry on completed intro → skipped, no dup", r.status === 200 && r.data.status === "skipped");
  const { count: introCount } = await admin
    .from("introductions").select("id", { count: "exact", head: true }).eq("match_id", matchId);
  check("exactly one introductions row", (introCount ?? 0) === 1);

  // ---------- inbound webhook ----------
  const replyTo = `intro+${intro.reply_token}@replies.passport.test`;

  r = await postWebhook(emailReceived(replyTo, cp1.personal_email, "Thanks! Does Tuesday work?"));
  check("valid signed inbound → processed", r.status === 200, `status=${r.status} action=${r.data?.action}`);

  const { data: msgs } = await admin
    .from("intro_messages").select("id,direction").eq("introduction_id", intro.id);
  check("inbound message stored", (msgs ?? []).some((x) => x.direction === "inbound"), `msgs=${msgs?.length}`);

  const { data: introAfter } = await admin
    .from("introductions").select("status").eq("id", intro.id).single();
  check("status advanced to replied", ["replied", "meeting_arranged", "meeting_confirmed"].includes(introAfter?.status));

  // duplicate delivery of the same event → deduped
  const evtId = `evt_dup_${Date.now()}`;
  await postWebhook(emailReceived(replyTo, cp1.personal_email, "dup body", evtId));
  r = await postWebhook(emailReceived(replyTo, cp1.personal_email, "dup body", evtId));
  check("duplicate webhook delivery deduped", r.data?.action === "ignored:duplicate_delivery");

  // spoofed sender → dropped
  r = await postWebhook(emailReceived(replyTo, "attacker@evil.example", "spoofed"));
  check("non-participant sender rejected", r.data?.action === "ignored:sender_not_participant");
  const { data: storedMsgs } = await admin
    .from("intro_messages").select("from_email").eq("introduction_id", intro.id);
  check(
    "spoofed message not stored (2 legit msgs only)",
    (storedMsgs ?? []).length === 2 &&
      !(storedMsgs ?? []).some((m) => m.from_email === "attacker@evil.example"),
    `stored=${storedMsgs?.length}`,
  );

  // ---------- meeting confirmation: individual → mutual ----------
  r = await post(`/api/matches/${matchId}/meeting-confirmed`, {});
  check("first confirm → awaiting_other", r.status === 200 && r.data.awaiting_other === true);

  r = await post(`/api/matches/${matchId}/meeting-confirmed`, {});
  check("same-side re-confirm → already, no dup event", r.status === 200 && r.data.already === true);

  // Counterpart confirms first (via their own route call — simulated here by
  // the admin write), then Sam's re-POST is the "second" confirm that trips
  // the mutual transition. Clearing Sam's flag makes him the second actor.
  await admin.from("introductions").update({
    counterpart_met_at: new Date().toISOString(),
    initiator_met_at: null,
  }).eq("id", intro.id);
  r = await post(`/api/matches/${matchId}/meeting-confirmed`, {});
  check("second side confirms → meeting_confirmed", r.status === 200 && r.data.status === "meeting_confirmed", `resp=${JSON.stringify(r.data)}`);

  const { count: completed } = await admin
    .from("engagement_events").select("id", { count: "exact", head: true })
    .eq("type", "meeting_completed").eq("meta->>match", matchId);
  check("exactly one meeting_completed event", (completed ?? 0) === 1);

  // ---------- consent-off path ----------
  await admin.from("consents").upsert(
    { profile_id: cp2.id, key: "email_intros", granted: false },
    { onConflict: "profile_id,key" },
  );
  cleanup.push(async () => {
    await admin.from("consents").upsert(
      { profile_id: cp2.id, key: "email_intros", granted: true },
      { onConflict: "profile_id,key" },
    );
  });

  r = await post("/api/matches", { alumni_id: cp2.id, email_consent: true });
  const match2 = r.data.match?.id as string;
  createdMatches.push(match2);
  cleanup.push(async () => {
    await admin.from("matches").delete().eq("id", match2);
  });
  r = await post(`/api/matches/${match2}/simulate`, { decision: "accept", email_consent: true });
  check("consent-off match still goes mutual", r.data.mutual === true);

  await new Promise((r) => setTimeout(r, 300));
  const { data: intro2 } = await admin
    .from("introductions").select("*").eq("match_id", match2).maybeSingle();
  check("no intro email sent when global consent off", !intro2 || intro2.status === "pending",
    `status=${intro2?.status}`);

  const { data: contact2 } = await userClient.rpc("get_match_contact", { p_match_id: match2 });
  check("email withheld when consent incomplete", contact2?.[0]?.personal_email === null);
  check("other contact fields still released", contact2?.[0]?.phone_e164 !== undefined);

  // ---------- send-policy matrix (unit, runs in log mode) ----------
  // EMAIL_MODE=log here → every policy is blocked. Simulate send mode to pin
  // the matrix: synthetic never deliverable, allowlist gates real users,
  // mixed → demo, joint only when both approved.
  const prevMode = process.env.EMAIL_MODE;
  const prevAllowed = process.env.INTRO_ALLOWED_EMAILS;
  process.env.EMAIL_MODE = "send";
  process.env.INTRO_ALLOWED_EMAILS = "real@alumnipassport.app,other@example.com";
  try {
    const syn = { personal_email: "fake@passport.test", is_synthetic: true };
    const real = { personal_email: "real@alumnipassport.app", is_synthetic: false };
    const real2 = { personal_email: "other@example.com", is_synthetic: false };
    const unlisted = { personal_email: "stranger@example.com", is_synthetic: false };

    check("synthetic alum is never a deliverable recipient",
      recipientPolicy(syn) === "synthetic");
    check("allowlisted real user is deliverable", recipientPolicy(real) === "deliverable");
    check("unlisted real user is blocked", recipientPolicy(unlisted) === "blocked");
    check("synthetic↔synthetic intro → simulate",
      introSendDecision(syn, { personal_email: "two@passport.test", is_synthetic: true }) === "simulate");
    check("mixed real/synthetic intro → demo",
      introSendDecision(real, syn) === "demo" && introSendDecision(syn, real2) === "demo");
    check("two approved real users → joint",
      introSendDecision(real, real2) === "joint");
    check("real + unlisted → simulate (never partial joint)",
      introSendDecision(real, unlisted) === "simulate");
    check("deliverableTo filters to approved reals only",
      deliverableTo([syn, real, unlisted]).join() === "real@alumnipassport.app");
  } finally {
    process.env.EMAIL_MODE = prevMode;
    process.env.INTRO_ALLOWED_EMAILS = prevAllowed;
  }

  // ---------- notifications surface ----------
  r = { status: (await get("/notifications")).status, data: {} };
  check("GET /notifications → 200", r.status === 200);
  r = await post("/api/notifications/read", { all: true });
  check("mark-all-read → ok", r.status === 200 && r.data.ok === true);
  const { count: unread } = await admin
    .from("notifications").select("id", { count: "exact", head: true })
    .eq("profile_id", sam.id).is("read_at", null);
  check("sam's notifications all read", (unread ?? 0) === 0, `unread=${unread}`);

  // ---------- cleanup ----------
  for (const fn of cleanup.reverse()) await fn();
  await admin.from("notifications").delete().in("match_id", createdMatches);
  console.log("\nCleaned up created matches/notifications.");
}

main().then(finish).catch((e) => { console.error(e); process.exit(1); });
