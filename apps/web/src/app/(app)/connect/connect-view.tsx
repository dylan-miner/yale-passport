"use client";

import { useState } from "react";
import type { MatchSummary } from "@/lib/matching";
import { Empty, Notice, initials } from "@/components/ui";

type Match = MatchSummary;

const INTRO_STAGES = [
  { key: "sent", label: "Intro sent" },
  { key: "meeting_arranged", label: "Meeting arranged" },
  { key: "meeting_confirmed", label: "Meeting confirmed" },
] as const;

function stageIndex(status: string | undefined): number {
  if (!status) return -1;
  if (status === "meeting_confirmed") return 2;
  if (status === "meeting_arranged") return 1;
  if (status === "pending" || status === "send_failed") return -1;
  return 0; // sent | simulated | replied
}

// Circle avatar in the prototype's navy style — photo when available.
function CirclePortrait({
  name,
  src,
  size = "size-16",
}: {
  name: string;
  src: string | null;
  size?: string;
}) {
  if (src) {
    return (
      // Signed /api/avatar route — not optimizable.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name}
        className={`${size} shrink-0 rounded-full object-cover object-top`}
      />
    );
  }
  return (
    <div
      className={`grid ${size} shrink-0 place-items-center rounded-full bg-[#224c6e] font-display text-xl text-white`}
    >
      {initials(name)}
    </div>
  );
}

export function ConnectView({
  initialMatches,
  profileId,
}: {
  initialMatches: Match[];
  profileId: string;
  me: { name: string; avatarUrl: string | null };
}) {
  const [matches, setMatches] = useState(initialMatches);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState<Record<string, boolean>>({});

  async function refresh() {
    const res = await fetch("/api/matches");
    if (res.ok) {
      const data = (await res.json()) as { matches: Match[] };
      setMatches(data.matches);
    }
  }

  async function call(
    url: string,
    body: Record<string, string | boolean>,
    key: string,
  ) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) setError(data.message ?? "Something went wrong.");
      await refresh();
    } catch {
      setError("Couldn't reach the server — try again.");
    } finally {
      setBusy(null);
    }
  }

  const respond = (id: string, action: "accept" | "decline") =>
    call(
      `/api/matches/${id}/respond`,
      action === "accept"
        ? { action, email_consent: emailConsent[id] === true }
        : { action },
      `respond-${id}`,
    );
  const simulate = (id: string, decision: "accept" | "decline") =>
    call(
      `/api/matches/${id}/simulate`,
      { decision, email_consent: decision === "accept" },
      `sim-${id}`,
    );
  const confirmMet = (id: string) =>
    call(`/api/matches/${id}/meeting-confirmed`, {}, `met-${id}`);
  const grantEmailConsent = (id: string) =>
    call(`/api/matches/${id}/email-consent`, {}, `email-${id}`);

  const incoming = matches.filter(
    (m) =>
      (m.status === "awaiting_counterpart" &&
        m.counterpart_id === profileId) ||
      (m.status === "proposed" && m.initiator_id === profileId),
  );
  const outgoing = matches.filter(
    (m) =>
      m.status === "awaiting_counterpart" && m.initiator_id === profileId,
  );
  const mutual = matches.filter((m) => m.status === "mutual");
  const closed = matches.filter((m) =>
    ["declined", "expired"].includes(m.status),
  );

  // Card head per the prototype: navy circle avatar, gold eyebrow, serif title.
  function CardHead({
    m,
    eyebrow,
    title,
  }: {
    m: Match;
    eyebrow: string;
    title: React.ReactNode;
  }) {
    return (
      <div className="flex items-center gap-4">
        <CirclePortrait
          name={m.counterpart.full_name}
          src={m.counterpart.avatar_url}
        />
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-[#aa7b1c]">
            {eyebrow}
          </p>
          <h2 className="mt-1 font-display text-3xl leading-tight">
            {title}
            {m.counterpart.is_synthetic && (
              <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                demo alum
              </span>
            )}
          </h2>
        </div>
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-[1240px] px-5 py-10 lg:px-10 lg:py-16">
      <p className="eyebrow">Connect</p>
      <h1 className="mt-2 font-display text-5xl lg:text-7xl">Introductions</h1>
      <p className="mt-4 max-w-2xl text-lg leading-8 text-[#5f7589]">
        Contact details stay private until both people say yes.
      </p>

      {error && (
        <div className="mt-6">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {matches.length === 0 ? (
        <div className="mt-10">
          <Empty
            title="No introductions yet."
            body="Ask your concierge — “find me someone in Boston in climate tech” — and requests will show up here."
          />
        </div>
      ) : (
        <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_330px]">
          <div className="flex flex-col gap-6">
            {incoming.map((m) => (
              <article key={m.id} className="card overflow-hidden">
                <div className="p-6 lg:p-9">
                  <CardHead
                    m={m}
                    eyebrow={
                      m.status === "proposed"
                        ? "Suggested for you"
                        : "Awaiting your response"
                    }
                    title={
                      <>
                        Meet {m.counterpart.full_name} &rsquo;
                        {String(m.counterpart.grad_year).slice(-2)}
                      </>
                    }
                  />
                  {m.match_reason && (
                    <div className="mt-8 border-l-2 border-[#c89b35] pl-6">
                      <p className="eyebrow">From your concierge</p>
                      <p className="mt-3 font-display text-xl leading-8 text-ink lg:text-2xl lg:leading-10">
                        {m.match_reason}
                      </p>
                    </div>
                  )}
                  <label className="mt-6 flex items-start gap-2 text-xs leading-snug text-ink">
                    <input
                      type="checkbox"
                      checked={emailConsent[m.id] === true}
                      onChange={(e) =>
                        setEmailConsent((prev) => ({
                          ...prev,
                          [m.id]: e.target.checked,
                        }))
                      }
                      className="mt-0.5 accent-yale"
                    />
                    <span>
                      Email me the introduction — if{" "}
                      {m.counterpart.full_name.split(" ")[0]} also opts in, the
                      concierge emails us each other&apos;s intro. My email is
                      shared only with them, and the concierge reads replies
                      addressed to it to help coordinate.
                    </span>
                  </label>
                  <div className="mt-8 flex flex-wrap gap-3">
                    <button
                      onClick={() => void respond(m.id, "accept")}
                      disabled={busy !== null}
                      className="rounded-full bg-[#073b70] px-6 py-3 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {busy === `respond-${m.id}` ? "…" : "I’m interested"}
                    </button>
                    <button
                      onClick={() => void respond(m.id, "decline")}
                      disabled={busy !== null}
                      className="rounded-full border border-[#173b5d]/25 px-6 py-3 text-sm font-semibold disabled:opacity-40"
                    >
                      Not this time
                    </button>
                  </div>
                </div>
              </article>
            ))}

            {mutual.map((m) => (
              <article key={m.id} className="card overflow-hidden">
                <div className="p-6 lg:p-9">
                  <CardHead
                    m={m}
                    eyebrow="Connected"
                    title={
                      <>
                        You &amp; {m.counterpart.full_name} &rsquo;
                        {String(m.counterpart.grad_year).slice(-2)}
                      </>
                    }
                  />

                  {m.intro && (
                    <div className="mt-7 flex items-start">
                      {INTRO_STAGES.map((s, i) => {
                        const reached = i <= stageIndex(m.intro!.status);
                        return (
                          <div
                            key={s.key}
                            className={`flex items-center ${i < INTRO_STAGES.length - 1 ? "flex-1" : ""}`}
                          >
                            <div className="flex flex-col items-center gap-1.5">
                              <span
                                className={`h-2.5 w-2.5 rounded-full ${
                                  reached
                                    ? "bg-yale"
                                    : "border-2 border-line bg-transparent"
                                }`}
                              />
                              <span
                                className={`whitespace-nowrap text-[10px] font-medium uppercase tracking-wide ${
                                  reached ? "text-yale" : "text-ink-soft"
                                }`}
                              >
                                {s.label}
                              </span>
                            </div>
                            {i < INTRO_STAGES.length - 1 && (
                              <span
                                className={`mx-3 -mt-5 h-px flex-1 ${
                                  i < stageIndex(m.intro!.status)
                                    ? "bg-yale/60"
                                    : "bg-line"
                                }`}
                              />
                            )}
                          </div>
                        );
                      })}
                      {m.intro.status === "send_failed" && (
                        <span className="ml-1 text-[11px] font-medium text-amber-700">
                          email didn&apos;t send
                        </span>
                      )}
                      {m.intro.status === "pending" &&
                        (() => {
                          const mine =
                            profileId === m.initiator_id
                              ? m.initiator_email_consent
                              : m.counterpart_email_consent;
                          const theirs =
                            profileId === m.initiator_id
                              ? m.counterpart_email_consent
                              : m.initiator_email_consent;
                          return mine === "granted" && theirs !== "granted" ? (
                            <span className="ml-1 text-[11px] text-ink-soft">
                              waiting for{" "}
                              {m.counterpart.full_name.split(" ")[0]} to opt in
                              to email
                            </span>
                          ) : null;
                        })()}
                    </div>
                  )}

                  {m.intro?.status === "pending" &&
                    (profileId === m.initiator_id
                      ? m.initiator_email_consent
                      : m.counterpart_email_consent) !== "granted" && (
                      <div className="mt-4 rounded-2xl border border-gold/30 bg-gold-soft/40 px-4 py-3">
                        <p className="text-xs leading-relaxed text-ink">
                          <span className="font-semibold">
                            Email me the intro
                          </span>{" "}
                          — if {m.counterpart.full_name.split(" ")[0]} also opts
                          in, the concierge emails you each other&apos;s intro.
                          Reply all to stay in touch; the concierge reads
                          replies addressed to it.
                        </p>
                        <button
                          onClick={() => void grantEmailConsent(m.id)}
                          disabled={busy !== null}
                          className="mt-2.5 rounded-full border border-yale/30 bg-white px-4 py-1.5 text-xs font-semibold text-yale transition hover:bg-yale hover:text-white disabled:opacity-40"
                        >
                          {busy === `email-${m.id}`
                            ? "…"
                            : "Send the intro email"}
                        </button>
                      </div>
                    )}

                  {m.intro_draft && (
                    <blockquote className="mt-7 border-l-2 border-[#c89b35] pl-6 font-display text-xl italic leading-9">
                      &ldquo;{m.intro_draft}&rdquo;
                    </blockquote>
                  )}
                </div>

                {m.contact ? (
                  <div className="border-t border-[#173b5d]/10 px-6 py-4 lg:px-9">
                    <p className="eyebrow !text-[10px]">
                      Shared with mutual consent
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {m.contact.personal_email ? (
                        <a
                          href={`mailto:${m.contact.personal_email}`}
                          className="rounded-full border border-yale/25 bg-white px-4 py-1.5 text-xs font-medium text-yale transition hover:bg-yale hover:text-white"
                        >
                          {m.contact.personal_email}
                        </a>
                      ) : (
                        <span className="rounded-full border border-dashed border-line px-4 py-1.5 text-xs text-ink-soft">
                          Email not shared
                        </span>
                      )}
                      {m.contact.phone_e164 && (
                        <a
                          href={`tel:${m.contact.phone_e164}`}
                          className="rounded-full border border-yale/25 bg-white px-4 py-1.5 text-xs font-medium text-yale transition hover:bg-yale hover:text-white"
                        >
                          {m.contact.phone_e164}
                        </a>
                      )}
                      {m.contact.linkedin_url && (
                        <a
                          href={m.contact.linkedin_url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full border border-yale/25 bg-white px-4 py-1.5 text-xs font-medium text-yale transition hover:bg-yale hover:text-white"
                        >
                          LinkedIn →
                        </a>
                      )}
                    </div>
                  </div>
                ) : null}

                {m.intro &&
                  ["sent", "simulated", "replied", "meeting_arranged"].includes(
                    m.intro.status,
                  ) &&
                  (() => {
                    const myMet =
                      profileId === m.initiator_id
                        ? m.intro!.initiator_met_at
                        : m.intro!.counterpart_met_at;
                    return (
                      <div className="flex items-center justify-between border-t border-[#173b5d]/10 px-6 py-3 lg:px-9">
                        <p className="text-xs text-ink-soft">
                          {myMet
                            ? "You confirmed — waiting on them."
                            : "Met up already? Close the loop."}
                        </p>
                        {!myMet && (
                          <button
                            onClick={() => void confirmMet(m.id)}
                            disabled={busy !== null}
                            className="rounded-full border border-yale/30 px-4 py-1.5 text-xs font-semibold text-yale transition hover:bg-yale hover:text-white disabled:opacity-40"
                          >
                            {busy === `met-${m.id}` ? "…" : "We've met"}
                          </button>
                        )}
                      </div>
                    );
                  })()}
              </article>
            ))}
          </div>

          <aside className="flex flex-col gap-6">
            <div className="card p-6">
              <p className="eyebrow">How it works</p>
              {[
                "You express interest",
                "They are asked privately",
                "Details unlock if both agree",
              ].map((x, i) => (
                <div className="mt-5 flex gap-3" key={x}>
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                      mutual.length > 0 || i === 0
                        ? "bg-[#d9ecdf] text-[#17613b]"
                        : "bg-[#eae4d8]"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <p className="pt-1 text-sm">{x}</p>
                </div>
              ))}
            </div>

            {outgoing.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="font-display text-lg font-semibold text-ink">
                  Waiting on them
                </h2>
                {outgoing.map((m) => (
                  <div key={m.id} className="card p-4">
                    <div className="flex items-start gap-3">
                      <CirclePortrait
                        name={m.counterpart.full_name}
                        src={m.counterpart.avatar_url}
                        size="size-11 !text-sm"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-ink">
                          {m.counterpart.full_name}
                        </p>
                        <p className="text-xs text-ink-soft">
                          {m.counterpart.current_city} · requested
                        </p>
                      </div>
                    </div>
                    {m.match_reason && (
                      <p className="mt-3 text-xs leading-snug text-ink-soft">
                        <span className="font-semibold text-ink">
                          What they see:
                        </span>{" "}
                        {m.match_reason}
                      </p>
                    )}
                    {m.counterpart.is_synthetic && (
                      <div className="mt-3 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                          Demo alum — no real person responds
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <button
                            onClick={() => void simulate(m.id, "accept")}
                            disabled={busy !== null}
                            className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                          >
                            Simulate accept
                          </button>
                          <button
                            onClick={() => void simulate(m.id, "decline")}
                            disabled={busy !== null}
                            className="rounded-full border border-amber-300 px-3 py-1 text-[11px] text-amber-900 disabled:opacity-40"
                          >
                            Simulate pass
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )}

            {closed.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="font-display text-lg font-semibold text-ink">
                  Earlier
                </h2>
                {closed.map((m) => (
                  <div key={m.id} className="card p-4">
                    <div className="flex items-start gap-3">
                      <CirclePortrait
                        name={m.counterpart.full_name}
                        src={m.counterpart.avatar_url}
                        size="size-11 !text-sm"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-ink">
                          {m.counterpart.full_name}
                        </p>
                        <p className="text-xs capitalize text-ink-soft">
                          {m.status}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
