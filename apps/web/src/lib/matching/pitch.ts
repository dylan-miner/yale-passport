import "server-only";
import { generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import type { Profile } from "@/lib/types";

// The intro pitch: the short note the counterpart sees on their Connect card
// ("Dane is a senior at Yale…"). The requester previews and edits it before
// the request is sent, so it is stored verbatim in matches.match_reason.

const MODEL = process.env.CONCIERGE_MODEL ?? "gpt-4o-mini";

export const PITCH_MAX = 600;

const norm = (v: string | null | undefined) => (v ? v.trim().toLowerCase() : "");
const first = (p: Pick<Profile, "full_name">) => p.full_name.split(" ")[0];

// Yale's year ends in May: from June on, next year's class are the seniors.
export function classStanding(gradYear: number, now = new Date()): string {
  const seniorClass =
    now.getMonth() >= 5 ? now.getFullYear() + 1 : now.getFullYear();
  const yearsLeft = gradYear - seniorClass;
  if (yearsLeft < 0) return `a Yale alum (class of ${gradYear})`;
  const standing = ["a senior", "a junior", "a sophomore", "a first-year"][
    yearsLeft
  ];
  return standing
    ? `${standing} at Yale (class of ${gradYear})`
    : `a Yale student (class of ${gradYear})`;
}

function work(p: Profile): string | null {
  return (
    [p.role_title, p.company].filter(Boolean).join(" at ") || p.industry || null
  );
}

function overlaps(a: Profile, b: Profile): string[] {
  const theirs = [...b.interests, ...b.networking_goals].map(norm);
  return [...a.interests, ...a.networking_goals]
    .filter((t) => theirs.includes(norm(t)))
    .filter((t, i, arr) => arr.findIndex((x) => norm(x) === norm(t)) === i);
}

// Deterministic fallback when the model is unavailable — verified facts only.
export function templatePitch(initiator: Profile, cp: Profile): string {
  const name = first(initiator);
  const w = work(initiator);
  const shared = overlaps(initiator, cp);
  const sameCompany =
    initiator.company && norm(initiator.company) === norm(cp.company);
  const lines = [
    `${name} is ${classStanding(initiator.grad_year)}${w ? ` — ${w}` : ""}, based in ${initiator.current_city}.`,
    shared.length
      ? `You both care about ${shared.slice(0, 2).join(" and ")}.`
      : sameCompany
        ? `You've both spent time at ${initiator.company}.`
        : null,
    `${name} would love to connect and compare notes.`,
  ];
  return lines.filter(Boolean).join(" ");
}

export function cleanPitch(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“']+|["”']+$/g, "")
    .slice(0, PITCH_MAX)
    .trim();
}

export async function generatePitch(args: {
  initiator: Profile;
  counterpart: Profile;
  instructions?: string;
  previous?: string;
}): Promise<string> {
  const { initiator: a, counterpart: b } = args;
  const fallback = templatePitch(a, b);
  try {
    const { text } = await generateText({
      model: openai(MODEL),
      temperature: 0.6,
      system:
        `You are the Passport concierge for Yale alumni. ${a.full_name} asked you to introduce them to ${b.full_name}. ` +
        `Write the short note ${first(b)} will read when deciding whether to accept. Its job is to make ${first(b)} genuinely want to say yes.\n` +
        `- Speak to ${first(b)} as "you" and describe ${first(a)} in the third person, starting with ${first(a)}'s name.\n` +
        `- 2–3 sentences, under 60 words. Warm and specific, not salesy: every sentence should carry a concrete fact. Avoid filler like "eager to connect", "valuable insights" or "opportunities". Plain text: no greeting, no sign-off, no quotation marks, no emoji.\n` +
        `- Open with who ${first(a)} is, then why ${first(b)} in particular is a good person for them to meet (concrete overlaps: company, field, interests, goals, city), then what ${first(a)} hopes to talk about.\n` +
        `- Use ONLY the facts provided and anything ${first(a)} states in their instructions. Never invent majors, schools, employers, achievements or shared history.\n` +
        `- Use ${first(a)}'s stated pronouns; if pronouns is null, use their name or they/them — never guess from a name.`,
      prompt:
        `Facts:\n${JSON.stringify({
          requester: {
            name: a.full_name,
            pronouns: a.pronouns,
            yale: classStanding(a.grad_year),
            current: work(a),
            past_roles: a.work_history.map((w) => `${w.title} at ${w.company}`),
            city: a.current_city,
            interests: a.interests,
            goals: a.networking_goals,
          },
          recipient: {
            first_name: first(b),
            yale_class: b.grad_year,
            current: work(b),
            past_roles: b.work_history.map((w) => `${w.title} at ${w.company}`),
            city: b.current_city,
            interests: b.interests,
            goals: b.networking_goals,
          },
          overlaps: overlaps(a, b),
        })}` +
        (args.previous ? `\n\nPrevious draft:\n${args.previous}` : "") +
        (args.instructions
          ? `\n\n${first(a)}'s instructions for this draft (follow them):\n${args.instructions}`
          : ""),
    });
    const pitch = cleanPitch(text);
    return pitch.length >= 40 ? pitch : fallback;
  } catch (err) {
    console.error("intro pitch generation failed:", err);
    return fallback;
  }
}
