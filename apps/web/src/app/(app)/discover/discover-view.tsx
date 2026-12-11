"use client";

import { useEffect, useMemo, useState } from "react";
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
import { Button, Empty, Notice, initials } from "@/components/ui";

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

const views = ["For you", "People", "Events", "Communities"] as const;
type View = (typeof views)[number];

const norm = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase();
const firstName = (n: string) => n.split(" ")[0];
const bg = (url: string) => ({ backgroundImage: `url('${url}')` });

// An honest "why this person" line — only claims backed by real profile data.
function reasonFor(a: AlumCard, me: DiscoverData["me"]): string {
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
  club: "Local chapter",
  group_chat: "Group chat",
  contact: "Contact",
  link: "Link",
};

// Community tiles rotate through the bundled editorial photos.
const COMMUNITY_PHOTOS = ["/photos/gathering.jpg", "/photos/library.jpg"];

export function DiscoverView({ data }: { data: DiscoverData }) {
  const router = useRouter();
  // A confirmed trip steers Discover to the travel city; browsing other
  // cities via the selector never changes where "home" is.
  const meCity = canonicalCity(data.me.city);
  // Confirmed context (trip, else residence). useState's initial value only
  // applies on first mount — sync explicitly so a location confirm (toast or
  // context card) followed by router.refresh() moves Discover to that city.
  const contextCity = canonicalCity(data.activeTrip?.city ?? data.me.city);
  const [city, setCity] = useState(contextCity);
  useEffect(() => setCity(contextCity), [contextCity]);
  const [view, setView] = useState<View>("For you");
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
  // The note the counterpart will see, drafted for review before sending.
  const [introDraft, setIntroDraft] = useState<{ id: string; text: string } | null>(null);
  const [drafting, setDrafting] = useState(false);

  const cities = useMemo(() => {
    // The selector only lists places alumni actually are — real event feeds
    // span dozens of one-off cities that shouldn't clutter discovery.
    // "Online" is appended so virtual events get their own view.
    const all = [...new Set<string>([
      meCity,
      ...(data.activeTrip ? [canonicalCity(data.activeTrip.city)] : []),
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
  const curated = view === "For you";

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

  async function draftIntro(alumniId: string) {
    setDrafting(true);
    setError(null);
    try {
      const res = await fetch("/api/matches/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alumni_id: alumniId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        pitch?: string;
        message?: string;
      };
      if (!res.ok || !body.pitch) {
        setError(body.message ?? "Couldn't draft the intro.");
        setPendingIntro(null);
      } else {
        setIntroDraft({ id: alumniId, text: body.pitch });
      }
    } catch {
      setError("Couldn't reach the server — try again.");
      setPendingIntro(null);
    } finally {
      setDrafting(false);
    }
  }

  function openIntro(alumniId: string) {
    if (pendingIntro === alumniId) {
      setPendingIntro(null);
      return;
    }
    setPendingIntro(alumniId);
    setEmailConsent(false);
    setIntroDraft(null);
    void draftIntro(alumniId);
  }

  async function requestIntro(alumniId: string, name: string, note: string) {
    setBusy(alumniId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alumni_id: alumniId,
          email_consent: emailConsent,
          note,
        }),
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

  // Portrait-topped card per the prototype's .passport-person pattern —
  // photo, name/role, ✧ reason, navy pill CTA. Real intro flow preserved.
  // A render helper, not a component: a component declared inside this one
  // would remount every render and drop focus from the draft textarea.
  function renderPersonCard(a: AlumCard) {
    const reason = reasonFor(a, data.me);
    const status = matchStatus[a.id];
    const work =
      [a.role_title, a.company].filter(Boolean).join(" at ") || a.industry;
    return (
      <article key={a.id} className="passport-card passport-person">
        <div
          className="passport-portrait"
          style={a.avatar_url ? bg(a.avatar_url) : undefined}
          role="img"
          aria-label={`Portrait of ${a.full_name}`}
        >
          {!a.avatar_url && (
            <span className="passport-initials">{initials(a.full_name)}</span>
          )}
        </div>
        <div className="passport-person-name">
          <strong>
            {a.full_name} &rsquo;{String(a.grad_year).slice(-2)}
          </strong>
          <p>{work}</p>
        </div>
        <p className="passport-reason">
          <span aria-hidden="true">✧</span>
          {reason}
        </p>
        {status === "mutual" ? (
          <Link
            href="/connect"
            className="passport-button text-center"
            style={{ margin: "0 12px 12px", display: "block" }}
          >
            Connected — view intro →
          </Link>
        ) : status === "awaiting_counterpart" || status === "proposed" ? (
          <p className="passport-person-name !pt-0 text-center text-[13px] font-semibold text-ink-soft">
            Requested — waiting on {firstName(a.full_name)}
          </p>
        ) : (
          <button
            className="passport-button"
            onClick={() => openIntro(a.id)}
            disabled={busy !== null}
          >
            Request introduction
          </button>
        )}
        {pendingIntro === a.id && (
          <div className="mx-3 mb-3 rounded-xl border border-yale/20 bg-[#faf6ef] p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
              What {firstName(a.full_name)} will see
            </p>
            {introDraft?.id === a.id ? (
              <textarea
                value={introDraft.text}
                onChange={(e) =>
                  setIntroDraft({ id: a.id, text: e.target.value })
                }
                maxLength={600}
                rows={6}
                disabled={busy !== null || drafting}
                aria-label={`Introduction note ${firstName(a.full_name)} will see`}
                className="mt-1.5 w-full resize-y rounded-lg border border-[#153b5f]/15 bg-white px-2.5 py-2 text-xs leading-5 text-ink focus:outline-none focus:ring-2 focus:ring-yale/30 disabled:opacity-60"
              />
            ) : (
              <p className="mt-1.5 text-xs text-ink-soft">
                Drafting your intro…
              </p>
            )}
            <label className="mt-2.5 flex items-start gap-2 text-xs leading-snug text-ink">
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
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() =>
                  introDraft?.id === a.id &&
                  void requestIntro(a.id, a.full_name, introDraft.text.trim())
                }
                disabled={
                  busy !== null ||
                  drafting ||
                  introDraft?.id !== a.id ||
                  !introDraft.text.trim()
                }
              >
                {busy === a.id ? "…" : "Send request"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void draftIntro(a.id)}
                disabled={busy !== null || drafting}
              >
                {drafting && introDraft?.id === a.id ? "Rewriting…" : "Rewrite"}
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
      </article>
    );
  }

  function EventTile({ e }: { e: Event }) {
    const d = fmtDate(e.starts_at);
    const inner = (
      <>
        <div className="passport-event-photo" style={bg(eventPhoto(e))}>
          <time>
            {d.day} {d.date}
          </time>
        </div>
        <div className="passport-tile-copy">
          <strong>{e.title}</strong>
          <p>
            {e.is_online
              ? "Online"
              : [e.venue, e.neighborhood].filter(Boolean).join(", ") ||
                e.city}{" "}
            · {d.time}
          </p>
        </div>
      </>
    );
    return e.url ? (
      <a
        href={e.url}
        target="_blank"
        rel="noreferrer"
        className="passport-card block"
      >
        {inner}
      </a>
    ) : (
      <article className="passport-card">{inner}</article>
    );
  }

  function CommunityTile({ r, index }: { r: CityResource; index: number }) {
    const photo =
      index === 0
        ? cityPhoto(city)
        : COMMUNITY_PHOTOS[(index - 1) % COMMUNITY_PHOTOS.length];
    return (
      <article className="passport-card">
        <div className="passport-event-photo" style={bg(photo)} />
        <div className="passport-tile-copy">
          <strong>{r.name}</strong>
          <p>
            {RESOURCE_LABEL[r.type]} · {city}
          </p>
          {r.url && (
            <a
              href={r.url}
              target="_blank"
              rel="noreferrer"
              className="passport-outline mt-3 inline-block"
            >
              Open →
            </a>
          )}
        </div>
      </article>
    );
  }

  const contextCard = (
    <div className="card p-5">
      <p className="eyebrow">Your context</p>
      <div className="mt-3 flex flex-col gap-2 text-sm text-ink">
        <p>
          <span className="text-ink-soft">Home base:</span>{" "}
          <span className="font-medium">{meCity}</span>
        </p>
        {data.activeTrip && (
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
        )}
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
        <div className="mt-3 rounded-xl border border-line bg-[#faf6ef] p-3">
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
                void reportLocation(reportCity.trim(), reportKind, reportEndsOn)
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
    </div>
  );

  return (
    <>
      <section
        className="passport-hero"
        style={bg(cityPhoto(city))}
      >
        <div className="passport-wrap passport-hero-copy">
          <p className="passport-label">Your Yale network</p>
          <h1>Explore {isOnline ? "online" : city}</h1>
          <p className="passport-intro">
            Find Yale alumni, events, and local chapters.
          </p>
          <select
            className="passport-location"
            aria-label="Explore a city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          >
            {cities.map((c) => (
              <option key={c} value={c}>
                {cityLabel(c)}
              </option>
            ))}
          </select>
        </div>
      </section>

      <div className="passport-subnav">
        <nav className="passport-wrap" aria-label="Discover views">
          {views.map((v) => (
            <button
              key={v}
              type="button"
              aria-current={view === v ? "page" : undefined}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </nav>
      </div>

      {(error || notice) && (
        <div className="passport-wrap mt-4 flex flex-col gap-3">
          {error && <Notice tone="error">{error}</Notice>}
          {notice && <Notice tone="success">{notice}</Notice>}
        </div>
      )}

      <div className="passport-wrap passport-body">
        <div className={curated ? "passport-grid" : undefined}>
          {(curated || view === "People") && (
            <section>
              <h2>
                People to meet
                {!isOnline && <span> in {city}</span>}
              </h2>
              <p className="passport-subtitle">
                Recommended based on your interests
                {data.activeTrip ? " and trip" : ""}.
              </p>
              {alumniInCity.length === 0 ? (
                <Empty
                  title="No alumni opted in here yet."
                  body="The concierge can still point you to events and communities — or try another city."
                  action={
                    <Link
                      href="/concierge"
                      className="passport-button inline-block"
                    >
                      Ask the concierge
                    </Link>
                  }
                />
              ) : (
                <>
                  <div className="passport-people">
                    {(curated
                      ? alumniInCity.slice(0, 3)
                      : alumniInCity
                    ).map((a) => (
                      renderPersonCard(a)
                    ))}
                  </div>
                  {curated && alumniInCity.length > 3 && (
                    <button
                      className="passport-outline mt-4"
                      onClick={() => setView("People")}
                    >
                      Browse people
                    </button>
                  )}
                </>
              )}
            </section>
          )}
          {curated && (
            <aside className="flex flex-col gap-4">
              <div className="passport-concierge">
                <span aria-hidden="true">✦</span>
                <h2>Your concierge</h2>
                <p>
                  Get alumni recommendations, event picks, and help with
                  introductions.
                </p>
                <Link href="/concierge" className="passport-outline">
                  Ask Concierge
                </Link>
              </div>
              {contextCard}
            </aside>
          )}
        </div>

        {(curated || view === "Events") && (
          <section className="passport-events">
            <h2>{isOnline ? "Online events" : `Events in ${city}`}</h2>
            {eventsInCity.length === 0 ? (
              <Empty title="Nothing scheduled right now." />
            ) : (
              <>
                <div className="passport-tiles">
                  {(curated
                    ? eventsInCity.slice(0, 2)
                    : eventsInCity
                  ).map((e) => (
                    <EventTile key={e.id} e={e} />
                  ))}
                </div>
                {curated && eventsInCity.length > 2 && (
                  <button
                    className="passport-outline mt-4"
                    onClick={() => setView("Events")}
                  >
                    Browse events
                  </button>
                )}
              </>
            )}
          </section>
        )}

        {(curated || view === "Communities") && (
          <section className="passport-events">
            <h2>Communities in {city}</h2>
            <p className="passport-subtitle">
              {curated
                ? "Local groups that match your interests."
                : "Explore the local chapter and interest groups."}
            </p>
            {resourcesInCity.length === 0 ? (
              <Empty title="No clubs or group chats listed here yet." />
            ) : (
              <>
                <div className="passport-tiles">
                  {(curated
                    ? resourcesInCity.slice(0, 2)
                    : resourcesInCity
                  ).map((r, i) => (
                    <CommunityTile key={r.id} r={r} index={i} />
                  ))}
                </div>
                {curated && resourcesInCity.length > 2 && (
                  <button
                    className="passport-outline mt-4"
                    onClick={() => setView("Communities")}
                  >
                    Browse communities
                  </button>
                )}
              </>
            )}
          </section>
        )}

        <p className="mt-10 text-xs text-ink-soft">
          <a className="underline" href="/photo-credits.html">
            Photo credits
          </a>
        </p>
      </div>
    </>
  );
}
