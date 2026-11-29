"use client";

import { useState } from "react";
import type { MatchSummary } from "@/lib/matching";
import { Avatar, Empty, Notice, initials } from "@/components/ui";

type Match = MatchSummary;

function StatusChip({ status }: { status: Match["status"] }) {
  const styles: Record<Match["status"], string> = {
    proposed: "bg-amber-100 text-amber-800",
    awaiting_counterpart: "bg-amber-100 text-amber-800",
    mutual: "bg-emerald-100 text-emerald-800",
    declined: "bg-ink/5 text-ink-soft",
    expired: "bg-ink/5 text-ink-soft",
  };
  const labels: Record<Match["status"], string> = {
    proposed: "Suggested",
    awaiting_counterpart: "Waiting",
    mutual: "Connected",
    declined: "Declined",
    expired: "Expired",
  };
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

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

// Rectangular portrait — the two halves of a mutual introduction.
function Portrait({ name, src }: { name: string; src: string | null }) {
  if (src) {
    return (
      // Signed /api/avatar route — not optimizable.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name}
        className="h-16 w-12 shrink-0 rounded-2xl object-cover sm:h-20 sm:w-16"
      />
    );
  }
  return (
    <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-yale to-yale-deep font-display text-base font-semibold text-white/85 sm:h-20 sm:w-16 sm:text-lg">
      {initials(name)}
    </div>
  );
}

function PersonRow({ m, large }: { m: Match; large?: boolean }) {
  const c = m.counterpart;
  const work =
    [c.role_title, c.company].filter(Boolean).join(" at ") || c.industry;
  return (
    <div className="flex items-start gap-3">
      <Avatar name={c.full_name} src={c.avatar_url} size={large ? "lg" : "md"} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p
            className={`truncate font-medium text-ink ${large ? "font-display text-lg" : ""}`}
          >
            {c.full_name}{" "}
            <span className="text-ink-soft">
              &lsquo;{String(c.grad_year).slice(-2)}
            </span>
          </p>
          {c.is_synthetic && (
            <span className="rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
              demo alum
            </span>
          )}
        </div>
        {work && <p className="truncate text-sm text-ink">{work}</p>}
        <p className="text-xs text-ink-soft">{c.current_city}</p>
      </div>
    </div>
  );
}

export function ConnectView({
  initialMatches,
  profileId,
  me,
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
          Connect
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight md:text-4xl">
          Introductions
        </h1>
        <p className="mt-1.5 text-sm text-ink-soft">
          Double opt-in — contact details unlock only when both of you say yes.
        </p>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {matches.length === 0 && (
        <Empty
          title="No introductions yet."
          body="Ask your concierge — “find me someone in Boston in climate tech” — and requests will show up here."
        />
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
        <div className="flex flex-col gap-8">
      {incoming.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Wants to meet you
          </h2>
          {incoming.map((m) => (
            <div
              key={m.id}
              className="rounded-3xl border border-yale/20 bg-white p-6 shadow-[0_2px_8px_rgba(0,53,107,0.06)]"
            >
              <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-yale">
                Introduction requested
              </p>
              <PersonRow m={m} large />
              {m.match_reason && (
                <p className="mt-4 font-display text-[15px] italic leading-relaxed text-ink">
                  {m.match_reason}
                </p>
              )}
              <label className="mt-4 flex items-start gap-2 text-xs leading-snug text-ink">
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
                  Email me the introduction — if {m.counterpart.full_name.split(" ")[0]} also
                  opts in, the concierge emails us each other&apos;s intro. My
                  email is shared only with them, and the concierge reads
                  replies addressed to it to help coordinate.
                </span>
              </label>
              <div className="mt-5 flex gap-2">
                <button
                  onClick={() => void respond(m.id, "accept")}
                  disabled={busy !== null}
                  className="rounded-full bg-yale px-5 py-2 text-sm font-medium text-white transition hover:bg-yale-deep disabled:opacity-40"
                >
                  {busy === `respond-${m.id}` ? "…" : "Accept intro"}
                </button>
                <button
                  onClick={() => void respond(m.id, "decline")}
                  disabled={busy !== null}
                  className="rounded-full border border-line px-5 py-2 text-sm text-ink transition hover:border-ink-soft disabled:opacity-40"
                >
                  Pass
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {mutual.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
            Connected
          </h2>
          {mutual.map((m) => (
            <div
              key={m.id}
              className="overflow-hidden rounded-3xl border border-gold/30 bg-letter"
            >
              <div className="flex items-start justify-between gap-3 p-7 pb-0">
                <div className="flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
                  {/* Two equal portraits joined by a gold connection mark */}
                  <div className="flex shrink-0 items-center">
                    <Portrait
                      name={m.counterpart.full_name}
                      src={m.counterpart.avatar_url}
                    />
                    <span className="mx-2.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                        <circle cx="8" cy="8" r="3.2" />
                        <circle cx="16.5" cy="9.5" r="2.6" />
                        <path d="M3.5 19c.6-3 2.4-4.6 4.5-4.6s3.9 1.6 4.5 4.6M14 15.4c2.6.1 4.4 1.6 5 4" />
                      </svg>
                    </span>
                    <Portrait name={me.name} src={me.avatarUrl} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-display text-lg font-medium leading-tight text-ink">
                        You & {m.counterpart.full_name}{" "}
                        <span className="text-ink-soft">
                          &lsquo;{String(m.counterpart.grad_year).slice(-2)}
                        </span>
                      </p>
                      {m.counterpart.is_synthetic && (
                        <span className="rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                          demo alum
                        </span>
                      )}
                    </div>
                    {(() => {
                      const c = m.counterpart;
                      const work =
                        [c.role_title, c.company].filter(Boolean).join(" at ") ||
                        c.industry;
                      return (
                        <>
                          {work && (
                            <p className="text-sm text-ink">{work}</p>
                          )}
                          <p className="text-xs text-ink-soft">
                            {c.current_city}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                </div>
                <StatusChip status={m.status} />
              </div>
              {m.intro && (
                <div className="mx-7 mt-5 flex items-start">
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
                          waiting for {m.counterpart.full_name.split(" ")[0]} to
                          opt in to email
                        </span>
                      ) : null;
                    })()}
                </div>
              )}
              {m.intro?.status === "pending" &&
                (profileId === m.initiator_id
                  ? m.initiator_email_consent
                  : m.counterpart_email_consent) !== "granted" && (
                  <div className="mx-6 mt-4 rounded-2xl border border-gold/30 bg-gold-soft/40 px-4 py-3">
                    <p className="text-xs leading-relaxed text-ink">
                      <span className="font-semibold">Email me the intro</span>{" "}
                      — if {m.counterpart.full_name.split(" ")[0]} also opts in,
                      the concierge emails you each other&apos;s intro. Reply
                      all to stay in touch; the concierge reads replies
                      addressed to it.
                    </p>
                    <button
                      onClick={() => void grantEmailConsent(m.id)}
                      disabled={busy !== null}
                      className="mt-2.5 rounded-full border border-yale/30 bg-white px-4 py-1.5 text-xs font-semibold text-yale transition hover:bg-yale hover:text-white disabled:opacity-40"
                    >
                      {busy === `email-${m.id}` ? "…" : "Send the intro email"}
                    </button>
                  </div>
                )}
              {m.intro_draft && (
                <div className="px-7 pt-6">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-gold">
                    From your concierge
                  </p>
                  <div className="mt-2 h-px w-10 bg-gold/60" />
                  <p className="mt-3 font-display text-lg italic leading-relaxed text-ink">
                    {m.intro_draft}
                  </p>
                </div>
              )}
              {m.contact ? (
                <div className="mt-5 border-t border-gold/25 bg-gold-soft/40 px-6 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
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
              ) : (
                <p className="px-6 pb-5 pt-4 text-sm text-ink-soft">
                  Contact details unavailable.
                </p>
              )}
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
                    <div className="flex items-center justify-between border-t border-gold/25 px-6 py-3">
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
            </div>
          ))}
        </section>
      )}

        </div>

        {/* Right rail — pending + history */}
        <aside className="mt-10 flex flex-col gap-6 lg:mt-0">
      {outgoing.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
            Waiting on them
          </h2>
          {outgoing.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-line bg-white p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <PersonRow m={m} />
                <StatusChip status={m.status} />
              </div>
              {m.match_reason && (
                <p className="mt-3 text-xs leading-snug text-ink-soft">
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
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
            Earlier
          </h2>
          {closed.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-2xl border border-line bg-white/60 px-4 py-3 opacity-70"
            >
              <p className="text-sm text-ink">
                {m.counterpart.full_name}
                <span className="text-ink-soft">
                  {" "}
                  · {m.status === "declined" ? "passed" : "expired"}
                </span>
              </p>
              <StatusChip status={m.status} />
            </div>
          ))}
        </section>
      )}

      {outgoing.length === 0 && closed.length === 0 && (
        <div className="rounded-3xl border border-line bg-white p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-soft">
            How it works
          </p>
          <p className="mt-2.5 text-sm leading-relaxed text-ink">
            Introductions are double opt-in — nothing is shared until you
            both say yes. Opt into email and the concierge sends a joint
            intro, then helps coordinate in-thread.
          </p>
        </div>
      )}
        </aside>
      </div>
    </div>
  );
}
