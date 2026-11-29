// Send-policy matrix for concierge emails. Pure module — no server-only —
// so smoke tests can import and pin the matrix directly.
//
//   recipientPolicy: is this profile an allowed real recipient right now?
//   introSendDecision: what happens for an intro between two participants?
//
//     joint     → both approved real users → genuine joint email to both
//     demo      → mixed synthetic/real → labeled demo email to the real one only
//     simulate  → anything else (synthetic-only, unapproved, log mode)

import type { Profile } from "@/lib/types";

export type RecipientPolicy = "deliverable" | "synthetic" | "blocked";
export type IntroSendDecision = "joint" | "demo" | "simulate";

function allowedList(): string[] {
  return (process.env.INTRO_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function emailMode(): "send" | "log" {
  return process.env.EMAIL_MODE === "send" ? "send" : "log";
}

export function recipientPolicy(
  p: Pick<Profile, "personal_email" | "is_synthetic">,
): RecipientPolicy {
  if (emailMode() !== "send") return "blocked";
  if (p.is_synthetic) return "synthetic"; // hard rule: never real mail to synthetic alums
  const addr = p.personal_email?.trim().toLowerCase();
  if (!addr || addr.endsWith(".test")) return "blocked";
  const allowed = allowedList();
  if (allowed.length > 0 && !allowed.includes(addr)) return "blocked";
  return "deliverable";
}

export function introSendDecision(
  a: Pick<Profile, "personal_email" | "is_synthetic">,
  b: Pick<Profile, "personal_email" | "is_synthetic">,
): IntroSendDecision {
  const pa = recipientPolicy(a);
  const pb = recipientPolicy(b);
  if (pa === "deliverable" && pb === "deliverable") return "joint";
  if (pa === "deliverable" || pb === "deliverable") {
    const other = pa === "deliverable" ? pb : pa;
    if (other === "synthetic") return "demo";
  }
  return "simulate";
}

// Recipients a real outbound may be addressed to right now — used by the
// concierge's in-thread replies as well as intro sends.
export function deliverableTo(
  people: Array<Pick<Profile, "personal_email" | "is_synthetic">>,
): string[] {
  return people
    .filter((p) => recipientPolicy(p) === "deliverable")
    .map((p) => p.personal_email!.trim());
}
