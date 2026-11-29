"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  CityResource,
  DirectoryProfile,
  Event,
  MatchStatus,
} from "@/lib/types";
import { cityPhoto, eventPhoto } from "@/lib/city-photos";
import { canonicalCity } from "@/lib/location/metros";
import {
  Badge,
  Button,
  Card,
  Empty,
  Notice,
  SectionHead,
  initials,
} from "@/components/ui";

export type AlumCard = DirectoryProfile & { avatar_url: string | null };

export type DiscoverData = {
  me: {
    id: string;
    city: string;
    home_city: string;
    industry: string | null;
    interests: string[];
    networking_goals: string[];
  };
  activeTrip: { city: string; since: string; endsOn: string | null } | null;
  alumni: AlumCard[];
  events: Event[];
  resources: CityResource[];
  matchStatus: Record<string, MatchStatus>;
};

const norm = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase();
const firstName = (n: string) => n.split(" ")[0];

// An honest "why this person" line — only claims backed by real profile data.
function reasonFor(
  a: AlumCard,
  me: DiscoverData["me"],
): string | null {
  const sharedInterests = a.interests.filter((i) =>
    me.interests.some((m) => norm(m) === norm(i)),
  );
  const sharedGoals = a.networking_goals.filter((g) =>
    me.networking_goals.some((m) => norm(m) === norm(g)),
  );
  const sameIndustry =
    a.industry && me.industry && norm(a.industry) === norm(me.industry);

  if (sharedInterests.length >= 2) {
    const [x, y] = sharedInterests;
    return sameIndustry
      ? `Also in ${a.industry} — you both care about ${x} and ${y}.`
      : `You both care about ${x} and ${y}.`;
  }
  if (sharedInterests.length === 1 && sharedGoals.length) {
    return `You both care about ${sharedInterests[0]} — and you're both here for ${sharedGoals[0]}.`;
  }
  if (sharedInterests.length === 1) {
    return `You both care about ${sharedInterests[0]}.`;
  }
  if (sharedGoals.length) return `You're both here for ${sharedGoals[0]}.`;
  if (sameIndustry) return `Also in ${a.industry} — an easy first call.`;
  const goal = a.networking_goals[0];
  if (goal) return `${firstName(a.full_name)} is here for ${goal}.`;
  return `Yale '${String(a.grad_year).slice(-2)} based in ${a.current_city}.`;
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString([], { weekday: "short" }),
    date: d.toLocaleDateString([], { month: "short", day: "numeric" }),
    time: d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
  };
}

const RESOURCE_LABEL: Record<CityResource["type"], string> = {
  club: "Club",
  group_chat: "Group chat",
  contact: "Contact",
  link: "Link",
};

// Large photography-led tile — image on top with the date overlaid, serif
// title and details below. The whole tile is the link.
function EventCard({ e }: { e: Event }) {
  const d = fmtDate(e.starts_at);
  const inner = (
    <>
      <div className="relative h-44 overflow-hidden">
        <Image
          src={eventPhoto(e)}
          alt=""
          fill
          className="object-cover transition duration-500 group-hover:scale-[1.03]"
          sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/30 to-transparent" />
        <span className="absolute left-3 top-3 rounded-lg bg-white/95 px-2.5 py-1 text-center text-[10px] font-bold uppercase leading-tight tracking-wide text-yale shadow">
          {d.day}
          <br />
          {d.date}
        </span>
        {e.source !== "seed" && (
          <span className="absolute right-3 top-3">
            <Badge tone={e.source === "yaa" ? "yale" : "gold"}>
              {e.source === "yaa" ? "YAA" : "Club"}
            </Badge>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-5">
        <p className="font-display text-lg font-semibold leading-snug text-ink">
          {e.title}
        </p>
        <p className="text-xs text-ink-soft">
          {d.time} ·{" "}
          {e.is_online
            ? "Online"
            : [e.venue, e.neighborhood].filter(Boolean).join(", ") || e.city}
        </p>
        {e.description && (
          <p className="mt-1 line-clamp-2 text-sm text-ink-soft">
            {e.description}
          </p>
        )}
        {e.url && (
          <p className="mt-2 text-sm font-medium text-yale">
            Details &amp; registration →
          </p>
        )}
      </div>
    </>
  );
  const cls =
    "group flex flex-col overflow-hidden rounded-3xl border border-line bg-white transition hover:border-yale/30 hover:shadow-[0_8px_24px_rgba(21,34,56,0.08)]";
  return e.url ? (
    <a href={e.url} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export function DiscoverView({ data }: { data: DiscoverData }) {
  const router = useRouter();
  // A confirmed trip steers Discover to the travel city; browsing other
  // cities via the selector never changes where "home" is.
  const meCity = canonicalCity(data.me.city);
  const [city, setCity] = useState(
    canonicalCity(data.activeTrip?.city ?? data.me.city),
  );
  const [matchStatus, setMatchStatus] = useState(data.matchStatus);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCity, setReportCity] = useState("");
  const [reportKind, setReportKind] = useState<"travel" | "relocation">(
    "travel",
  );
  const [reportEndsOn, setReportEndsOn] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [pendingIntro, setPendingIntro] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const cities = useMemo(() => {
    // The selector only lists places alumni actually are — real event feeds
    // span dozens of one-off cities that shouldn't clutter discovery.
    // "Online" is appended so virtual events get their own view.
    const all = [...new Set<string>([
      meCity,
      ...data.alumni.map((a) => canonicalCity(a.current_city)),
    ])].sort((a, b) =>
      a === meCity ? -1 : b === meCity ? 1 : a.localeCompare(b),
    );
    if (data.events.some((e) => e.is_online)) all.push("Online");
    return all;
  }, [data, meCity]);

  const alumniInCity = data.alumni.filter(
    (a) => canonicalCity(a.current_city) === city,
  );
  const eventsInCity =
    city === "Online"
      ? data.events.filter((e) => e.is_online)
      : data.events.filter(
          (e) => canonicalCity(e.city) === city && !e.is_online,
        );
  const resourcesInCity = data.resources.filter(
    (r) => canonicalCity(r.city) === city,
  );
  const isOnline = city === "Online";

  // What choosing a city means — labels carry the real context.
  const cityLabel = (c: string) =>
    c === meCity
      ? `Living in ${c}`
      : c === data.activeTrip?.city
        ? `Visiting ${c}`
        : c === "Online"
          ? "Online events"
          : `Exploring ${c}`;

  async function reportLocation(
    cityToReport: string,
    kind: "travel" | "relocation",
    endsOn?: string,
  ) {
    setReportBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/location/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: cityToReport,
          kind,
          source: "manual",
          ends_on: endsOn || null,
        }),
      });
      if (!res.ok) {
        setError("Couldn't save that — try again.");
      } else {
        setReportOpen(false);
        setNotice(
          kind === "relocation"
            ? `${cityToReport} is your new home base — check the concierge for recommendations.`
            : cityToReport === meCity
              ? `Welcome home — Discover is back on ${cityToReport}.`
              : `Trip noted — I'll send ${cityToReport} recommendations to your concierge thread.`,
        );
        router.refresh();
      }
    } catch {
      setError("Couldn't reach the server — try again.");
    } finally {
      setReportBusy(false);
    }
  }

  async function requestIntro(alumniId: string, name: string) {
    setBusy(alumniId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alumni_id: alumniId, email_consent: emailConsent }),
      });
      const body = (await res.json()) as { message?: string };
      if (!res.ok) {
        setError(body.message ?? "Couldn't send that request.");
      } else {
        setMatchStatus((prev) => ({
          ...prev,
          [alumniId]: "awaiting_counterpart",
        }));
        setPendingIntro(null);
        setNotice(
          `Intro request sent to ${name.split(" ")[0]} — find it on the Connect tab.`,
        );
      }
    } catch {
      setError("Couldn't reach the server — try again.");
    } finally {
      setBusy(null);
    }
  }

  // Portrait-led card — photo occupies roughly the top half, details and a
  // full-width CTA sit below. Equal-height cards; no truncation.
  function PersonCard({ a }: { a: AlumCard }) {
    const reason = reasonFor(a, data.me);
    const status = matchStatus[a.id];
    const work =
      [a.role_title, a.company].filter(Boolean).join(" at ") || a.industry;
    return (
      <div className="flex w-[16.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-3xl border border-line bg-white sm:w-auto sm:shrink">
        <div className="relative aspect-[4/3]">
          {a.avatar_url ? (
            // Signed /api/avatar route — not optimizable by next/image.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={a.avatar_url}
              alt={a.full_name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-yale to-yale-deep font-display text-5xl font-semibold text-white/85">
              {initials(a.full_name)}
            </div>
          )}
        </div>
        <div className="flex flex-1 flex-col p-5">
          <p className="font-display text-xl font-semibold tracking-tight text-ink">
            {a.full_name}{" "}
            <span className="font-normal text-ink-soft">
              &rsquo;{String(a.grad_year).slice(-2)}
            </span>
          </p>
          {work && <p className="mt-0.5 text-sm text-ink-soft">{work}</p>}
          {reason && (
            <p className="mt-3 flex items-start gap-1.5 text-[13px] leading-snug text-ink">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mt-0.5 h-4 w-4 shrink-0 text-gold">
                <circle cx="8" cy="8" r="3.2" />
                <circle cx="16.5" cy="9.5" r="2.6" />
                <path d="M3.5 19c.6-3 2.4-4.6 4.5-4.6s3.9 1.6 4.5 4.6M14 15.4c2.6.1 4.4 1.6 5 4" />
              </svg>
              {reason}
            </p>
          )}
          <div className="mt-auto pt-4">
            {status === "mutual" ? (
              <Link
                href="/connect"
                className="flex h-11 items-center justify-center rounded-xl bg-affirm-soft text-sm font-semibold text-affirm"
              >
                Connected — view intro →
              </Link>
            ) : status === "awaiting_counterpart" || status === "proposed" ? (
              <p className="flex h-11 items-center justify-center rounded-xl bg-amber-50 text-sm font-semibold text-amber-800">
                Requested — waiting on {firstName(a.full_name)}
              </p>
            ) : (
              <Button
                className="w-full"
                onClick={() => {
                  setPendingIntro(pendingIntro === a.id ? null : a.id);
                  setEmailConsent(false);
                }}
                disabled={busy !== null}
              >
                Request introduction
              </Button>
            )}
          </div>
          {pendingIntro === a.id && (
            <div className="mt-3 rounded-xl border border-yale/20 bg-paper/70 p-3">
              <label className="flex items-start gap-2 text-xs leading-snug text-ink">
                <input
                  type="checkbox"
                  checked={emailConsent}
                  onChange={(e) => setEmailConsent(e.target.checked)}
                  className="mt-0.5 accent-yale"
                />
                <span>
                  If {firstName(a.full_name)} also opts in, the concierge emails
                  us each other&apos;s intro. My email is shared only with them,
                  and the concierge reads replies addressed to it to help
                  coordinate.
                </span>
              </label>
              <div className="mt-2.5 flex gap-2">
                <Button
                  size="sm"
                  onClick={() => void requestIntro(a.id, a.full_name)}
                  disabled={busy !== null}
                >
                  {busy === a.id ? "…" : "Send request"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPendingIntro(null)}
                  disabled={busy !== null}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {/* Immersive hero — spans the full content width */}
      <div className="relative h-[19rem] overflow-hidden rounded-3xl md:h-[25rem]">
        <Image
          src={cityPhoto(city)}
          alt={`${city}`}
          fill
          priority
          className="object-cover"
          sizes="(max-width: 1152px) 100vw, 1152px"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-yale-night/80 via-yale-night/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 p-5 md:p-9">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-soft">
              Your Yale network
            </p>
            <h1 className="mt-1.5 font-display text-4xl font-semibold leading-[1.02] text-white md:text-6xl">
              A world of
              <br />
              connections.
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/85 md:text-base">
              Meet alumni, attend events, and find community wherever life
              takes you.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* City selector — label carries living/visiting/exploring context */}
            <label className="relative">
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                aria-label="Choose a city"
                className="h-11 appearance-none rounded-full bg-white/95 pl-5 pr-10 text-sm font-medium text-ink shadow-lg transition hover:bg-white focus:outline-none focus:ring-2 focus:ring-gold/60"
              >
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {cityLabel(c)}
                  </option>
                ))}
              </select>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </label>
            <p className="text-xs font-medium text-white/75">
              {alumniInCity.length} alumni · {eventsInCity.length} upcoming
              events
              {resourcesInCity.length > 0 &&
                ` · ${resourcesInCity.length} communities`}
            </p>
          </div>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {/* Below the hero: main recommendations + narrow concierge rail */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
      <div className="flex flex-col gap-12">
        {/* Alumni */}
        <section className="flex flex-col gap-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-ink">
                {isOnline
                  ? "People to meet everywhere"
                  : `People to meet in ${city}`}
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                Alumni we think you&apos;ll connect with, based on your
                interests{data.activeTrip ? " and trip" : ""}.
              </p>
            </div>
            {alumniInCity.length > 3 && (
              <button
                onClick={() => setShowAll((s) => !s)}
                className="hidden shrink-0 text-sm font-semibold text-yale hover:underline sm:block"
              >
                {showAll ? "Show less" : "View all →"}
              </button>
            )}
          </div>
          {alumniInCity.length === 0 ? (
            <Empty
              title="No alumni opted in here yet."
              body="The concierge can still point you to events and communities — or try another city."
              action={
                <Link
                  href="/concierge"
                  className="inline-block rounded-xl bg-yale px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-yale-deep"
                >
                  Ask the concierge
                </Link>
              }
            />
          ) : (
            <>
              {/* Mobile: horizontal discovery rail */}
              <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-1 sm:hidden">
                {alumniInCity.map((a) => (
                  <PersonCard key={a.id} a={a} />
                ))}
              </div>
              {/* Desktop: featured three, expandable to the full grid */}
              <div className="hidden gap-5 sm:grid sm:grid-cols-2 lg:grid-cols-3">
                {(showAll ? alumniInCity : alumniInCity.slice(0, 3)).map(
                  (a) => (
                    <PersonCard key={a.id} a={a} />
                  ),
                )}
              </div>
            </>
          )}
        </section>

        {/* Events */}
        <section className="flex flex-col gap-5">
          <SectionHead
            title={isOnline ? "Online events" : `Upcoming in ${city}`}
          />
          {eventsInCity.length === 0 ? (
            <Empty title="Nothing scheduled right now." />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {eventsInCity.slice(0, 6).map((e) => (
                <EventCard key={e.id} e={e} />
              ))}
            </div>
          )}
        </section>

        {/* Communities */}
        <section className="flex flex-col gap-5">
          <SectionHead title={`Communities in ${city}`} />
          {resourcesInCity.length === 0 ? (
            <Empty title="No clubs or group chats listed here yet." />
          ) : (
            <ul className="grid gap-x-8 border-y border-line-soft sm:grid-cols-2">
              {resourcesInCity.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-4 border-b border-line-soft py-4 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-gold">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                      <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{r.name}</p>
                    <p className="text-xs text-ink-soft">
                      {RESOURCE_LABEL[r.type]}
                    </p>
                  </div>
                  {r.url && (
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-sm font-semibold text-yale hover:underline"
                    >
                      Open →
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Right rail — concierge + context */}
      <aside className="mt-12 flex flex-col gap-4 lg:mt-0">
        {/* Cream concierge panel — visually distinct from the white cards */}
        <div className="rounded-3xl border border-gold/30 bg-letter p-6">
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5 text-gold">
              <path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4L12 2Z" />
            </svg>
            <h3 className="font-display text-xl font-semibold text-ink">
              Your concierge
            </h3>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">
            Get personalized introductions, event picks, and local
            recommendations — just ask.
          </p>
          <Link
            href="/concierge"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-yale transition hover:gap-2.5 hover:underline"
          >
            Ask Concierge →
          </Link>
        </div>

        <Card className="p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-soft">
            Your context
          </p>
          <div className="mt-3 flex flex-col gap-2 text-sm text-ink">
            <p>
              <span className="text-ink-soft">Home base:</span>{" "}
              <span className="font-medium">{meCity}</span>
            </p>
            {data.activeTrip ? (
              <div className="rounded-xl border border-yale/20 bg-yale/5 p-3">
                <p className="text-sm text-ink">
                  Visiting{" "}
                  <span className="font-medium">{data.activeTrip.city}</span>
                  {data.activeTrip.endsOn
                    ? ` through ${new Date(`${data.activeTrip.endsOn}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" })}`
                    : ""}
                </p>
                <button
                  onClick={() => void reportLocation(data.me.city, "travel")}
                  disabled={reportBusy}
                  className="mt-2 text-xs font-semibold text-yale underline underline-offset-2 disabled:opacity-40"
                >
                  I&rsquo;m back home
                </button>
              </div>
            ) : null}
          </div>
          {!reportOpen ? (
            <button
              onClick={() => setReportOpen(true)}
              className="mt-3 text-xs font-medium text-yale underline underline-offset-2 hover:text-yale-deep"
            >
              {data.activeTrip
                ? "Somewhere else? Report it"
                : "Traveling or moved? Tell us"}
            </button>
          ) : (
            <div className="mt-3 rounded-xl border border-line bg-paper/60 p-3">
              <p className="text-xs font-medium text-ink">
                Where are you — visit or move?
              </p>
              <input
                value={reportCity}
                onChange={(e) => setReportCity(e.target.value)}
                placeholder="City (e.g. Chicago)"
                list="discover-cities"
                className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-ink"
              />
              <datalist id="discover-cities">
                {cities.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["travel", "relocation"] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setReportKind(k)}
                    className={
                      reportKind === k
                        ? "rounded-full bg-yale px-3 py-1 text-xs font-semibold text-white"
                        : "rounded-full border border-line px-3 py-1 text-xs text-ink hover:border-yale/50"
                    }
                  >
                    {k === "travel" ? "Just visiting" : "I moved"}
                  </button>
                ))}
              </div>
              {reportKind === "travel" && (
                <label className="mt-2 flex items-center gap-1.5 text-xs text-ink-soft">
                  until
                  <input
                    type="date"
                    value={reportEndsOn}
                    onChange={(e) => setReportEndsOn(e.target.value)}
                    className="rounded-lg border border-line bg-white px-2 py-1 text-xs text-ink"
                  />
                </label>
              )}
              <div className="mt-3 flex gap-2">
                <Button
                  size="sm"
                  disabled={reportBusy || reportCity.trim().length < 2}
                  onClick={() =>
                    void reportLocation(
                      reportCity.trim(),
                      reportKind,
                      reportEndsOn,
                    )
                  }
                >
                  {reportBusy ? "…" : "Save"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setReportOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Card>

      </aside>
      </div>
    </div>
  );
}
