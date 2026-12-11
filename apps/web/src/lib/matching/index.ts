import "server-only";
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Channel, Introduction, Match, Profile } from "@/lib/types";
import {
  appendMessage,
  logEngagement,
  notifyConcierge,
} from "@/lib/concierge/store";
import { notify } from "@/lib/notifications";
import { maybeSendIntro } from "@/lib/email/intros";
import { cleanPitch, generatePitch } from "./pitch";

const MODEL = process.env.CONCIERGE_MODEL ?? "gpt-4o-mini";

// ---------- shared helpers ----------

const norm = (v: string | null | undefined) => (v ? v.trim().toLowerCase() : "");
const firstName = (p: Pick<Profile, "full_name">) => p.full_name.split(" ")[0];

// Safe fields shown on a match card — same surface as the directory view.
export type CounterpartCard = Pick<
  Profile,
  | "id"
  | "full_name"
  | "grad_year"
  | "current_city"
  | "industry"
  | "company"
  | "role_title"
  | "interests"
  | "networking_goals"
  | "is_synthetic"
  | "avatar_path"
> & { avatar_url: string | null };

export type MatchSummary = Match & {
  counterpart: CounterpartCard;
  contact?: {
    full_name: string;
    personal_email: string | null;
    phone_e164: string | null;
    linkedin_url: string | null;
  } | null;
  intro?: Pick<
    Introduction,
    "status" | "initiator_met_at" | "counterpart_met_at" | "sent_at"
  > | null;
};

function counterpartCard(p: Profile): CounterpartCard {
  return {
    id: p.id,
    full_name: p.full_name,
    grad_year: p.grad_year,
    current_city: p.current_city,
    industry: p.industry,
    company: p.company,
    role_title: p.role_title,
    interests: p.interests,
    networking_goals: p.networking_goals,
    is_synthetic: p.is_synthetic,
    avatar_path: p.avatar_path,
    avatar_url: p.avatar_path ? `/api/avatar/${p.id}` : null,
  };
}

// ---------- request an introduction ----------

export type IntroResult =
  | { ok: true; match: Match; counterpartName: string; message: string }
  | {
      ok: false;
      message: string;
      // Set when a request between the pair already exists, so the UI can
      // show "sent"/"connected" state instead of an error.
      reason?: "already_pending" | "already_matched";
    };

type IntroFailure = Extract<IntroResult, { ok: false }>;

// Every check a request must pass before it is drafted or sent: not self,
// counterpart exists and accepts introductions, no live request between them.
async function checkIntroEligibility(
  initiator: Profile,
  alumniId: string,
): Promise<{ ok: true; counterpart: Profile } | IntroFailure> {
  const supabase = createAdminClient();

  if (alumniId === initiator.id) {
    return { ok: false, message: "You can't request an intro to yourself." };
  }

  const { data: counterpart, error: cpError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", alumniId)
    .maybeSingle();
  if (cpError || !counterpart) {
    return { ok: false, message: "Alumni not found." };
  }
  const cp = counterpart as Profile;
  const cpFirst = firstName(cp);

  const { data: hasIntroConsent } = await supabase.rpc("has_consent", {
    p_profile_id: alumniId,
    p_key: "introductions",
  });
  if (!hasIntroConsent) {
    return {
      ok: false,
      message: `${cpFirst} hasn't opted into introductions, so I can't request one. Want me to look for someone similar?`,
    };
  }

  // (A→B) OR (B→A) — flat OR terms are each AND'd filters inside and() groups.
  const pair = `and(initiator_id.eq.${initiator.id},counterpart_id.eq.${alumniId}),and(initiator_id.eq.${alumniId},counterpart_id.eq.${initiator.id})`;
  const { data: existing } = await supabase
    .from("matches")
    .select("id,status")
    .or(pair)
    .in("status", ["proposed", "awaiting_counterpart", "mutual"])
    .maybeSingle();
  if (existing) {
    return {
      ok: false,
      reason:
        existing.status === "mutual" ? "already_matched" : "already_pending",
      message:
        existing.status === "mutual"
          ? "You two already matched — the intro is on your Connect tab."
          : "An introduction request is already in flight for this person. You'll hear back as soon as they respond.",
    };
  }

  return { ok: true, counterpart: cp };
}

// Draft the note the counterpart will read, for the requester to review and
// edit before anything is sent. `instructions`/`previous` drive revisions.
export async function draftIntro(args: {
  initiator: Profile;
  alumniId: string;
  instructions?: string;
  previous?: string;
  // The requester's own wording, used as-is instead of generating.
  exactText?: string;
}): Promise<
  { ok: true; pitch: string; counterpart: Profile } | IntroFailure
> {
  const check = await checkIntroEligibility(args.initiator, args.alumniId);
  if (!check.ok) return check;
  const exact = args.exactText ? cleanPitch(args.exactText) : "";
  if (exact) return { ok: true, pitch: exact, counterpart: check.counterpart };
  const pitch = await generatePitch({
    initiator: args.initiator,
    counterpart: check.counterpart,
    instructions: args.instructions,
    previous: args.previous,
  });
  return { ok: true, pitch, counterpart: check.counterpart };
}

// Shared by the concierge tool and POST /api/matches. All authorization and
// consent checks live here — callers only supply the authenticated initiator.
// `note` is the pitch the requester approved; without one we generate it.
export async function requestIntro(args: {
  initiator: Profile;
  alumniId: string;
  channel: Channel;
  emailConsent?: boolean;
  note?: string;
}): Promise<IntroResult> {
  const { initiator, alumniId, channel } = args;
  const supabase = createAdminClient();

  const check = await checkIntroEligibility(initiator, alumniId);
  if (!check.ok) return check;
  const cp = check.counterpart;
  const cpFirst = firstName(cp);

  const shared = [...initiator.interests, ...initiator.networking_goals]
    .map(norm)
    .filter((t) =>
      [...cp.interests, ...cp.networking_goals].map(norm).includes(t),
    )
    .filter((t, i, a) => a.indexOf(t) === i);
  const approved = args.note ? cleanPitch(args.note) : "";
  const reason =
    approved || (await generatePitch({ initiator, counterpart: cp }));

  const { data: match, error: insertError } = await supabase
    .from("matches")
    .insert({
      initiator_id: initiator.id,
      counterpart_id: alumniId,
      context: "requested",
      status: "awaiting_counterpart",
      initiator_response: "accepted",
      counterpart_response: "pending",
      initiator_email_consent: args.emailConsent ? "granted" : "pending",
      match_reason: reason,
      shared_interests: shared,
    })
    .select("*")
    .single();
  if (insertError) return { ok: false, message: insertError.message };

  await logEngagement("match_requested", initiator.id, {
    counterpart: alumniId,
    channel,
  });
  await notify(alumniId, {
    type: "intro_request",
    title: `${initiator.full_name} asked for an introduction`,
    body: reason,
    link: "/connect",
    matchId: match.id,
  });
  await notifyConcierge(
    alumniId,
    `Heads up — ${initiator.full_name} (Yale '${String(initiator.grad_year).slice(-2)}) asked me to introduce you two. ${reason} Want me to connect you? Reply yes to accept or no to pass.`,
    channel,
  );

  return {
    ok: true,
    match: match as Match,
    counterpartName: cp.full_name,
    message: `Intro request sent to ${cpFirst}. It's double opt-in — I'll let you know the moment they respond.${
      args.emailConsent
        ? " If they opt in too, I'll email you both the intro — replies addressed to me are read by the concierge."
        : ""
    }`,
  };
}

// ---------- respond / lifecycle ----------

export type RespondResult =
  | { ok: true; status: Match["status"]; mutual: boolean }
  | { ok: false; message: string };

// `actor` is the profile performing the response. For real users the API route
// derives it from the session; the simulator passes the synthetic profile.
export async function respondToMatch(args: {
  matchId: string;
  actor: Profile;
  accept: boolean;
  emailConsent?: boolean;
}): Promise<RespondResult> {
  const { matchId, actor, accept } = args;
  const supabase = createAdminClient();

  const { data: m } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .maybeSingle();
  if (!m) return { ok: false, message: "Match not found." };
  const match = m as Match;

  const isInitiator = actor.id === match.initiator_id;
  const isCounterpart = actor.id === match.counterpart_id;
  if (!isInitiator && !isCounterpart) {
    return { ok: false, message: "You are not a participant in this match." };
  }
  if (["mutual", "declined", "expired"].includes(match.status)) {
    return { ok: true, status: match.status, mutual: match.status === "mutual" };
  }
  if (isInitiator && match.status === "awaiting_counterpart") {
    return { ok: false, message: "You're waiting on the other person's response." };
  }
  if (isCounterpart && match.status === "proposed") {
    return { ok: false, message: "The initiator hasn't responded yet." };
  }

  const roleColumn = isInitiator ? "initiator_response" : "counterpart_response";
  const consentColumn = isInitiator
    ? "initiator_email_consent"
    : "counterpart_email_consent";

  if (!accept) {
    const { error } = await supabase
      .from("matches")
      .update({
        status: "declined",
        resolved_at: new Date().toISOString(),
        [roleColumn]: "declined",
      })
      .eq("id", matchId)
      .eq("status", match.status);
    if (error) return { ok: false, message: error.message };

    const otherId = isInitiator ? match.counterpart_id : match.initiator_id;
    await notifyConcierge(
      otherId,
      `${firstName(actor)} passed on the introduction this time — no worries, I'll keep looking.`,
    );
    await logEngagement("match_declined", actor.id, { match: matchId });
    return { ok: true, status: "declined", mutual: false };
  }

  const nextStatus: Match["status"] = isInitiator
    ? "awaiting_counterpart"
    : "mutual";
  const { error } = await supabase
    .from("matches")
    .update({
      status: nextStatus,
      [roleColumn]: "accepted",
      // Per-match email consent is captured at accept time — explicit grant
      // or explicit decline; absence of the flag leaves it 'pending'.
      ...(args.emailConsent !== undefined
        ? { [consentColumn]: args.emailConsent ? "granted" : "declined" }
        : {}),
      ...(nextStatus === "mutual"
        ? { resolved_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", matchId)
    .eq("status", match.status);
  if (error) return { ok: false, message: error.message };

  if (nextStatus === "awaiting_counterpart") {
    await logEngagement("match_initiator_accepted", actor.id, { match: matchId });
    return { ok: true, status: nextStatus, mutual: false };
  }

  await resolveMutual(matchId);
  return { ok: true, status: "mutual", mutual: true };
}

// Mutual reached: draft the intro, open the match conversation, notify both.
async function resolveMutual(matchId: string) {
  const supabase = createAdminClient();
  const { data: m } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();
  if (!m) return;
  const match = m as Match;

  const { data: people } = await supabase
    .from("profiles")
    .select("*")
    .in("id", [match.initiator_id, match.counterpart_id]);
  const initiator = people?.find((p) => p.id === match.initiator_id) as
    | Profile
    | undefined;
  const counterpart = people?.find((p) => p.id === match.counterpart_id) as
    | Profile
    | undefined;
  if (!initiator || !counterpart) return;

  const intro = await generateIntroDraft(initiator, counterpart, match);

  const { data: convo } = await supabase
    .from("conversations")
    .insert({
      kind: "match",
      match_id: matchId,
      profile_a: match.initiator_id,
      profile_b: match.counterpart_id,
    })
    .select("id")
    .single();
  if (convo) {
    await appendMessage({
      conversationId: convo.id,
      senderType: "concierge",
      channel: "app",
      direction: "outbound",
      body: intro,
    });
  }

  await supabase
    .from("matches")
    .update({ intro_draft: intro })
    .eq("id", matchId);

  await notifyConcierge(
    match.initiator_id,
    `${firstName(counterpart)} said yes — you're connected! Your intro and their contact details are on the Connect tab.`,
  );
  await notifyConcierge(
    match.counterpart_id,
    `You're connected with ${firstName(initiator)} — I sent your intro to the Connect tab along with their contact details.`,
  );
  await notify(match.initiator_id, {
    type: "match_mutual",
    title: `You're connected with ${firstName(counterpart)}`,
    body: "Your intro is on the Connect tab.",
    link: "/connect",
    matchId,
  });
  await notify(match.counterpart_id, {
    type: "match_mutual",
    title: `You're connected with ${firstName(initiator)}`,
    body: "Your intro is on the Connect tab.",
    link: "/connect",
    matchId,
  });
  await logEngagement("match_mutual", null, { match: matchId });

  // Agent-facilitated email intro: fires only when both sides granted email
  // consent (per-match + global). Any failure is logged and surfaced in-app;
  // it never rolls back the mutual match.
  try {
    await maybeSendIntro(matchId);
  } catch (err) {
    console.error("intro email dispatch failed:", err);
    await logEngagement("intro_email_failed", null, {
      match: matchId,
      error: err instanceof Error ? err.message.slice(0, 200) : "dispatch",
    });
  }
}

async function generateIntroDraft(
  a: Profile,
  b: Profile,
  match: Match,
): Promise<string> {
  const shared = (match.shared_interests ?? []) as string[];
  const fallback = `${firstName(a)}, meet ${firstName(b)} — ${b.full_name}, Yale '${String(b.grad_year).slice(-2)}${b.company ? `, ${b.role_title ?? ""} at ${b.company}` : ""} in ${b.current_city}. ${firstName(b)}, this is ${a.full_name}, Yale '${String(a.grad_year).slice(-2)}${a.company ? `, ${a.role_title ?? ""} at ${a.company}` : ""}. ${shared.length ? `You both care about ${shared.slice(0, 2).join(" and ")} — ` : ""}you're both in ${a.current_city}, so I'll leave it to you two from here.`;

  try {
    const { text } = await generateText({
      model: openai(MODEL),
      temperature: 0.7,
      system:
        "You write short, warm double-opt-in introductions for an alumni network, like a mutual friend texting both people. 2-4 sentences, plain text, no subject line. Mention one concrete thing they share. End by handing the conversation off to them.",
      prompt: `Introduce these two Yale alumni to each other (address both by first name):\n\n${a.full_name} ('${String(a.grad_year).slice(-2)}) — ${[a.role_title, a.company].filter(Boolean).join(" at ") || a.industry || "Yale alum"}, ${a.current_city}. Interests: ${a.interests.join(", ") || "—"}. Goals: ${a.networking_goals.join(", ") || "—"}.\n\n${b.full_name} ('${String(b.grad_year).slice(-2)}) — ${[b.role_title, b.company].filter(Boolean).join(" at ") || b.industry || "Yale alum"}, ${b.current_city}. Interests: ${b.interests.join(", ") || "—"}. Goals: ${b.networking_goals.join(", ") || "—"}.\n\nShared: ${shared.join(", ") || "Yale + same city"}. Context: ${match.match_reason ?? "mutual opt-in introduction"}.`,
    });
    return text.trim() || fallback;
  } catch (err) {
    console.error("intro generation failed:", err);
    return fallback;
  }
}

// ---------- queries ----------

export async function getMatchesForProfile(
  profileId: string,
): Promise<MatchSummary[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("matches")
    .select("*")
    .or(`initiator_id.eq.${profileId},counterpart_id.eq.${profileId}`)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const matches = (data ?? []) as Match[];
  if (matches.length === 0) return [];

  const { data: introRows } = await supabase
    .from("introductions")
    .select("match_id,status,initiator_met_at,counterpart_met_at,sent_at")
    .in("match_id", matches.map((m) => m.id));
  const introByMatch = new Map(
    (introRows ?? []).map((i) => [
      i.match_id,
      {
        status: i.status,
        initiator_met_at: i.initiator_met_at,
        counterpart_met_at: i.counterpart_met_at,
        sent_at: i.sent_at,
      },
    ]),
  );

  const otherIds = matches.map((m) =>
    m.initiator_id === profileId ? m.counterpart_id : m.initiator_id,
  );
  const { data: people } = await supabase
    .from("profiles")
    .select("*")
    .in("id", otherIds);
  const byId = new Map((people ?? []).map((p) => [p.id, p as Profile]));

  return matches.map((m) => {
    const otherId =
      m.initiator_id === profileId ? m.counterpart_id : m.initiator_id;
    return {
      ...m,
      counterpart: counterpartCard(byId.get(otherId)!),
      intro: introByMatch.get(m.id) ?? null,
    };
  });
}
