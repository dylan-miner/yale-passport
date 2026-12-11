"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { initials } from "@/components/ui";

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
  // requested: alumni the concierge already sent an intro request to.
  // drafts: alumni_id → intro note drafted for the user to review/edit.
  meta?: {
    alumni?: AlumRec[];
    events?: EventRec[];
    requested?: string[];
    drafts?: Record<string, string>;
  } | null;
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

const bg = (url: string) => ({ backgroundImage: `url('${url}')` });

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

function TypingBubble() {
  return (
    <div className="card flex max-w-[85%] gap-1.5 rounded-[24px] px-5 py-4 shadow-sm">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-soft"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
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

const NOTE_MAX = 600;

async function fetchDraft(alumniId: string): Promise<string> {
  const res = await fetch("/api/matches/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ alumni_id: alumniId }),
  });
  const b = (await res.json().catch(() => ({}))) as {
    pitch?: string;
    message?: string;
  };
  if (!res.ok || !b.pitch) throw new Error(b.message ?? "Couldn't draft the intro.");
  return b.pitch;
}

function SuggestedMatch({
  a,
  myInterests,
  initialDraft,
  onSend,
  onError,
  sent,
}: {
  a: AlumRec;
  myInterests: string[];
  // Draft the concierge wrote this turn; null shows the request button.
  initialDraft: string | null;
  onSend: (a: AlumRec, note: string) => Promise<void>;
  onError: (message: string) => void;
  sent: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(initialDraft);
  const [busy, setBusy] = useState<"drafting" | "sending" | null>(null);
  const first = a.name.split(" ")[0];
  const norm = (v: string) => v.trim().toLowerCase();
  const shared = a.interests.filter((i) =>
    myInterests.some((m) => norm(m) === norm(i)),
  );
  const goal = a.networking_goals[0];
  const why =
    shared.length >= 2
      ? `You both care about ${shared[0]} and ${shared[1]}.`
      : shared.length === 1
        ? `You both care about ${shared[0]}.`
        : goal
          ? `${first} is here for ${goal}.`
          : `Yale '${String(a.class_year).slice(-2)} based in ${a.city}.`;

  async function draftNow() {
    setBusy("drafting");
    try {
      setDraft(await fetchDraft(a.alumni_id));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't draft the intro.");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!draft?.trim()) return;
    setBusy("sending");
    try {
      await onSend(a, draft.trim());
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="grid sm:grid-cols-[150px_1fr]">
        <div
          className="passport-portrait !h-[150px] sm:!h-full"
          style={a.avatar_url ? bg(a.avatar_url) : undefined}
          role="img"
          aria-label={`Portrait of ${a.name}`}
        >
          {!a.avatar_url && (
            <span className="passport-initials">{initials(a.name)}</span>
          )}
        </div>
        <div className="min-w-0 p-5">
          <p className="eyebrow">Suggested match</p>
          <h3 className="mt-2 font-display text-2xl">
            {a.name} &rsquo;{String(a.class_year).slice(-2)}
          </h3>
          <p className="mt-1 text-sm text-[#587088]">
            {[a.work, a.city].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-3 text-sm leading-6">{why}</p>
          {sent ? (
            <p className="mt-4 text-sm font-semibold text-[#17613b]">
              Request sent — waiting on {first}
            </p>
          ) : draft === null ? (
            <button
              onClick={() => void draftNow()}
              disabled={busy !== null}
              className="mt-4 rounded-full bg-[#073b70] px-5 py-3 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy === "drafting"
                ? "Drafting your intro…"
                : "Request a private introduction"}
            </button>
          ) : null}
        </div>
      </div>
      {/* Full-width below the photo row: inside the info column it made the
          card tall and the portrait (which fills that height) a narrow strip. */}
      {!sent && draft !== null && (
        <div className="border-t border-[#153b5f]/10 p-5">
          <div className="rounded-2xl border border-[#c89b35]/40 bg-[#faf6ef] p-4">
            <p className="eyebrow">What {first} will see</p>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={NOTE_MAX}
              rows={5}
              disabled={busy !== null}
              aria-label={`Introduction note ${first} will see`}
              className="mt-2 w-full resize-y rounded-xl border border-[#153b5f]/15 bg-white px-3 py-2.5 text-sm leading-6 text-ink focus:outline-none focus:ring-2 focus:ring-[#073b70]/30 disabled:opacity-60"
            />
            <p className="mt-1 text-[11px] leading-4 text-ink-soft">
              Edit it here, or tell the concierge what to change. Nothing is
              sent until you press Send.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => void send()}
                disabled={busy !== null || !draft.trim()}
                className="rounded-full bg-[#073b70] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                {busy === "sending" ? "Sending…" : "Send request"}
              </button>
              <button
                onClick={() => void draftNow()}
                disabled={busy !== null}
                className="rounded-full border border-[#153b5f]/20 px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-40"
              >
                {busy === "drafting" ? "Rewriting…" : "Rewrite"}
              </button>
              <button
                onClick={() => setDraft(null)}
                disabled={busy !== null}
                className="px-2 py-2.5 text-sm text-ink-soft underline-offset-2 hover:underline disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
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
              <div
                className="w-32 shrink-0 bg-cover bg-center"
                style={bg(e.image_url)}
                role="img"
                aria-label=""
              />
            )}
            <div className="min-w-0 flex-1 p-4">
              <p className="eyebrow !text-[10px]">{e.source}</p>
              <p className="mt-1 font-display text-base font-semibold leading-snug text-ink">
                {e.title}
              </p>
              <p className="mt-1 text-xs text-ink-soft">{meta}</p>
            </div>
            {e.register_url && (
              <span className="m-4 flex shrink-0 items-center self-center rounded-full border border-[#aa7927] bg-[#faf5eb] px-4 py-2 text-xs font-semibold text-[#17314b]">
                Register →
              </span>
            )}
          </>
        );
        const cls = "card flex overflow-hidden";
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
  context,
}: {
  initialMessages: ChatMessage[];
  firstName: string;
  city: string;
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
  const [introSent, setIntroSent] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildRows(messages), [messages]);

  // Only the newest draft for each person is editable; older cards fall back
  // to the request button. Requests the concierge sent mark every card sent.
  const { latestDraftMsg, requestedIds } = useMemo(() => {
    const latest: Record<string, string> = {};
    const requested = new Set<string>();
    for (const m of messages) {
      for (const id of Object.keys(m.meta?.drafts ?? {})) latest[id] = m.id;
      for (const id of m.meta?.requested ?? []) requested.add(id);
    }
    return { latestDraftMsg: latest, requestedIds: requested };
  }, [messages]);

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

  async function requestIntro(a: AlumRec, note: string) {
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alumni_id: a.alumni_id,
          email_consent: true,
          note,
        }),
      });
      const b = res.ok
        ? null
        : ((await res.json().catch(() => ({}))) as {
            message?: string;
            reason?: string;
          });
      // A request that already exists (e.g. the concierge sent it) is not an
      // error for the user: just show the card as sent.
      if (res.ok || b?.reason === "already_pending" || b?.reason === "already_matched") {
        setIntroSent((s) => new Set(s).add(a.alumni_id));
      } else {
        setError(b?.message ?? `Couldn't send the intro request to ${a.name}.`);
      }
    } catch {
      setError("Couldn't reach the server — try again.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  const suggestions = [
    "Who should I meet?",
    `Find an event in ${city}`,
    "Help me reconnect",
  ];

  const tripEnd = context.trip?.endsOn
    ? new Date(`${context.trip.endsOn}T12:00:00`).toLocaleDateString([], {
        month: "short",
        day: "numeric",
      })
    : null;

  // Context line — real interests, honestly framed.
  const contextLine =
    context.interests.length > 0
      ? `Exploring ${context.interests
          .slice(0, 3)
          .join(", ")
          .replace(/, ([^,]*)$/, ", and $1")}${
          context.industry ? ` — ${context.industry.toLowerCase()}` : ""
        }.`
      : "Exploring the alumni network and what the city has to offer.";

  return (
    // grid-cols-1 (= minmax(0,1fr)) + min-w-0 below: without them the column
    // grew to the nowrap suggestion chips' width and overflowed phones.
    // Negative bottom margin cancels the layout's <main> bottom padding
    // (pb-24 phones / md:pb-6): the sticky composer already reserves its own
    // space, and on desktop the blue context panel should reach the bottom.
    <section className="mx-auto -mb-24 grid min-h-[calc(100vh-74px)] max-w-[1440px] grid-cols-1 md:-mb-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      {/* Location context panel — desktop only */}
      {/* Pinned below the 74px header so only the chat column scrolls */}
      <aside className="hidden border-r border-[#153b5f]/10 bg-[#0a3157] p-9 text-white lg:sticky lg:top-[74px] lg:flex lg:h-[calc(100dvh-74px)] lg:flex-col lg:self-start lg:overflow-y-auto">
        <div
          className="mb-6 h-40 rounded-xl bg-cover bg-center"
          style={bg("/photos/yale.jpg")}
          role="img"
          aria-label="Yale Old Campus and Harkness Tower"
        />
        <p className="eyebrow !text-[#e4bd5e]">Your context</p>
        <h1 className="mt-5 font-display text-4xl leading-tight">
          {city}
          {tripEnd && (
            <>
              ,<br />
              through {tripEnd}
            </>
          )}
        </h1>
        <p className="mt-5 leading-7 text-white/70">{contextLine}</p>
        <p className="mt-3 text-sm leading-6 text-white/50">
          {context.alumniCount} alumni in the directory ·{" "}
          {context.eventCount} upcoming events
        </p>
        <div className="mt-auto rounded-3xl bg-white/10 p-6">
          <p className="text-sm text-white/60">Private by design</p>
          <p className="mt-2 text-sm leading-6">
            Passport asks each person before revealing contact information.
          </p>
        </div>
      </aside>

      <div className="flex min-h-[calc(100vh-74px)] min-w-0 flex-col">
        <div className="border-b border-[#153b5f]/10 px-5 py-7 lg:px-12">
          <p className="eyebrow">Concierge</p>
          <h2 className="mt-2 font-display text-4xl lg:text-5xl">
            Ask the Concierge
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-7 lg:px-12">
          <div className="mx-auto max-w-3xl space-y-5">
            {rows.map((row) =>
              row.kind === "sep" ? (
                <div key={row.key} className="flex items-center gap-3 !my-7">
                  <div className="h-px flex-1 bg-line" />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-ink-soft">
                    {row.label}
                  </span>
                  <div className="h-px flex-1 bg-line" />
                </div>
              ) : row.sender === "user" ? (
                <div key={row.key} className="flex flex-col items-end gap-2">
                  {row.items.map((m, i) => (
                    <div
                      key={m.id}
                      className="flex max-w-[85%] flex-col items-end"
                    >
                      <div className="rounded-[24px] bg-[#073b70] px-5 py-4 text-[15px] leading-7 text-white shadow-sm [overflow-wrap:anywhere]">
                        {renderBody(m.body)}
                      </div>
                      {i === row.items.length - 1 && (
                        <p className="mt-1 text-[11px] text-ink-soft">
                          {formatTime(m.at)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div key={row.key} className="flex flex-col gap-3">
                  {row.items.map((m, i) => (
                    <div key={m.id}>
                      <div className="card max-w-[85%] rounded-[24px] px-5 py-4 text-[15px] leading-7 shadow-sm [overflow-wrap:anywhere]">
                        {renderBody(m.body)}
                      </div>
                      {m.meta?.alumni?.map((a) => (
                        <div key={a.alumni_id} className="mt-3">
                          <SuggestedMatch
                            a={a}
                            myInterests={context.interests}
                            initialDraft={
                              latestDraftMsg[a.alumni_id] === m.id
                                ? (m.meta?.drafts?.[a.alumni_id] ?? null)
                                : null
                            }
                            onSend={requestIntro}
                            onError={setError}
                            sent={
                              introSent.has(a.alumni_id) ||
                              requestedIds.has(a.alumni_id)
                            }
                          />
                        </div>
                      ))}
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
              ),
            )}
            {pending && <TypingBubble />}
            <div ref={endRef} />
          </div>
        </div>

        <div className="sticky bottom-0 bg-[#f7f3eb]/95 px-5 pb-24 pt-4 backdrop-blur md:pb-6 lg:px-12">
          <div className="mx-auto max-w-3xl">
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
            {suggestions.length > 0 && (
              <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="whitespace-nowrap rounded-full border border-[#173b5d]/20 bg-white px-4 py-2 text-xs font-semibold"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={onSubmit}
              className="flex rounded-full border border-[#173b5d]/15 bg-white p-2 shadow-xl"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about people, gatherings, or your trip…"
                maxLength={2000}
                className="min-w-0 flex-1 bg-transparent px-4 outline-none"
                aria-label="Message the concierge"
              />
              <button
                type="submit"
                disabled={pending || !input.trim()}
                className="rounded-full bg-[#073b70] px-5 py-3 text-sm font-semibold text-white disabled:opacity-40"
              >
                Send
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
