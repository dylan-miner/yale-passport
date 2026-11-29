"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Image from "next/image";
import { Avatar } from "@/components/ui";
import { cityPhoto } from "@/lib/city-photos";

export type AlumRec = {
  alumni_id: string;
  name: string;
  class_year: number;
  city: string;
  work: string | null;
  interests: string[];
  networking_goals: string[];
  avatar_url: string | null;
};

export type EventRec = {
  title: string;
  when: string;
  where: string | null;
  neighborhood?: string | null;
  about?: string | null;
  image_url?: string | null;
  source: string;
  register_url: string | null;
};

export type ChatMessage = {
  id: string;
  sender: "user" | "concierge";
  body: string;
  at: string;
  meta?: { alumni?: AlumRec[]; events?: EventRec[] } | null;
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Markdown-lite: **bold**, *italic*, and "- " bullets — enough for the
// concierge's actual output without shipping a full markdown parser.
function renderBody(text: string): ReactNode {
  return (
    <>
      {text.split("\n").map((line, li) => {
        const trimmed = line.trimStart();
        const bullet = /^[-•]\s+/.test(trimmed);
        const content = bullet ? trimmed.replace(/^[-•]\s+/, "") : line;
        const parts = content
          .split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g)
          .map((seg, i) => {
            if (
              seg.startsWith("**") &&
              seg.endsWith("**") &&
              seg.length > 4
            ) {
              return (
                <strong key={i} className="font-semibold">
                  {seg.slice(2, -2)}
                </strong>
              );
            }
            if (seg.startsWith("*") && seg.endsWith("*") && seg.length > 2) {
              return <em key={i}>{seg.slice(1, -1)}</em>;
            }
            return <span key={i}>{seg}</span>;
          });
        if (bullet) {
          return (
            <span key={li} className="flex gap-2">
              <span className="shrink-0 text-ink-soft">•</span>
              <span>{parts}</span>
            </span>
          );
        }
        if (content === "") return <span key={li} className="block h-2" />;
        return (
          <span key={li} className="block">
            {parts}
          </span>
        );
      })}
    </>
  );
}

function ConciergeAvatar({ size = "sm" }: { size?: "sm" | "md" }) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-yale font-display font-semibold text-white ${
        size === "sm" ? "h-6 w-6 text-[11px]" : "h-8 w-8 text-sm"
      }`}
    >
      Y
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="flex items-start gap-3">
      <ConciergeAvatar />
      <span className="flex gap-1 pt-2">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-soft"
            style={{ animationDelay: `${i * 150}ms` }}
          />
        ))}
      </span>
    </div>
  );
}

type Row =
  | { kind: "sep"; key: string; label: string }
  | { kind: "group"; key: string; sender: "user" | "concierge"; items: ChatMessage[] };

// Date separators + sender grouping (consecutive same-sender messages
// within a few minutes share one bubble stack).
function buildRows(messages: ChatMessage[]): Row[] {
  const rows: Row[] = [];
  let lastDay = "";
  let group: ChatMessage[] = [];
  let groupSender: ChatMessage["sender"] | null = null;
  let groupAt = 0;

  const flush = () => {
    if (!group.length || !groupSender) return;
    rows.push({
      kind: "group",
      key: group[0].id,
      sender: groupSender,
      items: group,
    });
    group = [];
    groupSender = null;
  };

  for (const m of messages) {
    const day = new Date(m.at).toDateString();
    const t = new Date(m.at).getTime();
    if (day !== lastDay) {
      flush();
      rows.push({ kind: "sep", key: `sep-${day}`, label: dayLabel(m.at) });
      lastDay = day;
    }
    const sameStreak = m.sender === groupSender && t - groupAt < 5 * 60 * 1000;
    if (!sameStreak) flush();
    group.push(m);
    groupSender = m.sender;
    groupAt = t;
  }
  flush();
  return rows;
}

// ── Rich recommendation cards (rendered from tool results in message.meta) ──

function AlumniCards({
  alumni,
  myInterests,
  onRequest,
  sentIds,
  busyId,
}: {
  alumni: AlumRec[];
  myInterests: string[];
  onRequest: (a: AlumRec) => void;
  sentIds: Set<string>;
  busyId: string | null;
}) {
  const norm = (v: string) => v.trim().toLowerCase();
  const reason = (a: AlumRec) => {
    const shared = a.interests.filter((i) =>
      myInterests.some((m) => norm(m) === norm(i)),
    );
    if (shared.length >= 2)
      return `You both care about ${shared[0]} and ${shared[1]}.`;
    if (shared.length === 1) return `You both care about ${shared[0]}.`;
    const goal = a.networking_goals[0];
    if (goal) return `${a.name.split(" ")[0]} is here for ${goal}.`;
    return null;
  };
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {alumni.map((a) => {
        const sent = sentIds.has(a.alumni_id);
        return (
          <div
            key={a.alumni_id}
            className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white"
          >
            <div className="flex items-start gap-3.5 p-4">
              {a.avatar_url ? (
                // Signed /api/avatar route — not optimizable.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={a.avatar_url}
                  alt={a.name}
                  className="h-16 w-16 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-yale font-display text-lg font-semibold text-white">
                  {a.name
                    .split(" ")
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join("")}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-display text-base font-semibold leading-tight text-ink">
                  {a.name}{" "}
                  <span className="font-normal text-ink-soft">
                    &rsquo;{String(a.class_year).slice(-2)}
                  </span>
                </p>
                {a.work && (
                  <p className="mt-0.5 text-xs leading-snug text-ink-soft">
                    {a.work}
                  </p>
                )}
              </div>
            </div>
            {reason(a) && (
              <p className="px-4 pb-2 text-xs leading-snug text-ink">
                {reason(a)}
              </p>
            )}
            <div className="mt-auto p-4 pt-1">
              {sent ? (
                <p className="flex h-10 items-center justify-center rounded-xl bg-amber-50 text-xs font-semibold text-amber-800">
                  Requested — waiting on {a.name.split(" ")[0]}
                </p>
              ) : (
                <button
                  onClick={() => onRequest(a)}
                  disabled={busyId !== null}
                  className="h-10 w-full rounded-xl bg-yale text-xs font-semibold text-white transition hover:bg-yale-deep disabled:opacity-40"
                >
                  {busyId === a.alumni_id ? "Sending…" : "Request intro"}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EventCards({ events }: { events: EventRec[] }) {
  return (
    <div className="mt-4 flex flex-col gap-3">
      {events.map((e, i) => {
        const d = new Date(e.when);
        const meta = [
          d.toLocaleDateString([], {
            weekday: "short",
            month: "short",
            day: "numeric",
          }),
          d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
          e.where,
        ]
          .filter(Boolean)
          .join(" · ");
        const inner = (
          <>
            {e.image_url && (
              <div className="relative h-24 w-32 shrink-0 overflow-hidden">
                <Image
                  src={e.image_url}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="128px"
                />
              </div>
            )}
            <div className="min-w-0 flex-1 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
                {e.source}
              </p>
              <p className="mt-1 font-display text-base font-semibold leading-snug text-ink">
                {e.title}
              </p>
              <p className="mt-1 text-xs text-ink-soft">{meta}</p>
            </div>
            {e.register_url && (
              <span className="m-4 flex h-10 shrink-0 items-center self-center rounded-xl border border-gold/50 px-4 text-xs font-semibold text-gold transition group-hover:bg-gold group-hover:text-white">
                Register →
              </span>
            )}
          </>
        );
        const cls =
          "group flex overflow-hidden rounded-2xl border border-line bg-white transition hover:border-yale/30";
        return e.register_url ? (
          <a key={i} href={e.register_url} target="_blank" rel="noreferrer" className={cls}>
            {inner}
          </a>
        ) : (
          <div key={i} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

export function ConciergeChat({
  initialMessages,
  city,
  userAvatar,
  context,
}: {
  initialMessages: ChatMessage[];
  firstName: string;
  city: string;
  userAvatar: { name: string; url: string | null };
  context: {
    homeCity: string;
    visiting: boolean;
    trip: { since: string; endsOn: string | null } | null;
    industry: string | null;
    company: string | null;
    interests: string[];
    alumniCount: number;
    eventCount: number;
  };
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [introBusy, setIntroBusy] = useState<string | null>(null);
  const [introSent, setIntroSent] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildRows(messages), [messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  async function send(text: string) {
    const body = text.trim();
    if (!body || pending) return;

    setError(null);
    setInput("");
    setPending(true);
    const optimistic: ChatMessage = {
      id: `local-${crypto.randomUUID()}`,
      sender: "user",
      body,
      at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const res = await fetch("/api/concierge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: body }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        replies: {
          id: string;
          sender_type: string;
          body: string;
          meta?: ChatMessage["meta"];
          created_at: string;
        }[];
      };
      setMessages((prev) => [
        ...prev,
        ...data.replies.map((r) => ({
          id: r.id,
          sender: "concierge" as const,
          body: r.body,
          at: r.created_at,
          meta: r.meta,
        })),
      ]);
    } catch {
      setError("Couldn't reach the concierge. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function requestIntro(a: AlumRec) {
    setIntroBusy(a.alumni_id);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alumni_id: a.alumni_id, email_consent: true }),
      });
      if (res.ok) {
        setIntroSent((s) => new Set(s).add(a.alumni_id));
      } else {
        const b = (await res.json().catch(() => ({}))) as { message?: string };
        setError(b.message ?? `Couldn't send the intro request to ${a.name}.`);
      }
    } catch {
      setError("Couldn't reach the server — try again.");
    } finally {
      setIntroBusy(null);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  const suggestions =
    messages.length <= 1
      ? [
          `Find Yale alumni in ${city}`,
          `What events are coming up in ${city}?`,
          "What's on my profile?",
        ]
      : [];

  const tripDates = context.trip
    ? `${new Date(context.trip.since).toLocaleDateString([], { month: "short", day: "numeric" })}${
        context.trip.endsOn
          ? ` – ${new Date(`${context.trip.endsOn}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" })}`
          : ""
      }`
    : null;

  return (
    <div className="lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-12">
      {/* Location context panel — photography-led, desktop only */}
      <aside className="hidden lg:block">
        <div className="relative h-[36rem] overflow-hidden rounded-3xl">
          <Image
            src={cityPhoto(city)}
            alt={city}
            fill
            className="object-cover"
            sizes="19rem"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-yale-night/85 via-yale-night/25 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-6 text-white">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/70">
              {context.visiting ? "Visiting soon" : "Home base"}
            </p>
            <p className="font-display text-3xl font-semibold leading-tight">
              {city}
            </p>
            {tripDates && <p className="text-sm text-white/85">{tripDates}</p>}
            <div className="mt-1 flex flex-col gap-1.5 border-t border-white/20 pt-3 text-sm text-white/85">
              <p>{context.alumniCount} alumni in the directory</p>
              <p>{context.eventCount} upcoming events</p>
            </div>
          </div>
        </div>
        <p className="mt-4 px-1 text-xs text-ink-soft">
          {context.visiting
            ? `Home base: ${context.homeCity}`
            : `Home base — ${context.homeCity}`}
        </p>
      </aside>

      {/* Open conversational workspace */}
      <div className="flex h-[calc(100dvh-12.5rem)] min-h-[30rem] flex-col md:h-[calc(100dvh-9rem)]">
        <header className="border-b border-line-soft pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
            ✦ Concierge
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink md:text-4xl">
            How can I help you feel at home?
          </h1>
        </header>

        {/* Thread — unboxed, editorial */}
        <div className="flex-1 overflow-y-auto py-6 pr-1">
          {messages.length <= 1 && !pending && (
            <div className="mb-8 max-w-md">
              <p className="font-display text-lg italic text-ink">
                Say hi — or try one of these.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-full border border-line bg-white px-4 py-2 text-sm text-ink transition hover:border-yale hover:text-yale"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {rows.map((row) =>
              row.kind === "sep" ? (
                <div key={row.key} className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-line-soft" />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-ink-soft">
                    {row.label}
                  </span>
                  <div className="h-px flex-1 bg-line-soft" />
                </div>
              ) : row.sender === "user" ? (
                <div
                  key={row.key}
                  className="flex items-start justify-end gap-2.5"
                >
                  <div className="flex max-w-[85%] flex-col items-end gap-2 md:max-w-[70%]">
                    {row.items.map((m, i) => (
                      <div key={m.id}>
                        <div className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-yale/8 px-4 py-3 text-[15px] leading-relaxed text-ink">
                          {renderBody(m.body)}
                        </div>
                        {i === row.items.length - 1 && (
                          <p className="mt-1 text-right text-[11px] text-ink-soft">
                            {formatTime(m.at)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                  <Avatar
                    name={userAvatar.name}
                    src={userAvatar.url}
                    size="sm"
                  />
                </div>
              ) : (
                <div key={row.key} className="flex items-start gap-3">
                  <ConciergeAvatar />
                  <div className="flex min-w-0 max-w-full flex-1 flex-col gap-2 md:max-w-[92%]">
                    {row.items.map((m, i) => (
                      <div key={m.id}>
                        <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
                          {renderBody(m.body)}
                        </div>
                        {m.meta?.alumni?.length ? (
                          <AlumniCards
                            alumni={m.meta.alumni}
                            myInterests={context.interests}
                            onRequest={(a) => void requestIntro(a)}
                            sentIds={introSent}
                            busyId={introBusy}
                          />
                        ) : null}
                        {m.meta?.events?.length ? (
                          <EventCards events={m.meta.events} />
                        ) : null}
                        {i === row.items.length - 1 && (
                          <p className="mt-1.5 text-[11px] text-ink-soft">
                            {formatTime(m.at)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ),
            )}
            {pending && <TypingBubble />}
            <div ref={endRef} />
          </div>
        </div>

        {error && (
          <div className="mb-3 flex items-center justify-between rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="ml-3 font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Composer — spacious, anchored to the bottom */}
        <form
          onSubmit={onSubmit}
          className="flex items-center gap-3 rounded-full border border-line bg-white py-2 pl-6 pr-2 shadow-[0_2px_12px_rgba(21,34,56,0.07)]"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about alumni, events, or your trip…"
            maxLength={2000}
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-soft/70"
            aria-label="Message the concierge"
          />
          <button
            type="submit"
            disabled={pending || !input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-yale text-white transition hover:bg-yale-deep disabled:opacity-40"
            aria-label="Send message"
          >
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-4 w-4 -translate-x-px translate-y-px rotate-45"
            >
              <path d="M10.894 2.553a1 1 0 0 0-1.788 0l-7 14a1 1 0 0 0 1.169 1.409l5-1.429A1 1 0 0 0 9 15.571V11a1 1 0 1 1 2 0v4.571a1 1 0 0 0 .725.962l5 1.428a1 1 0 0 0 1.17-1.408l-7-14Z" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  );
}
