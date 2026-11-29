// Deliberately no "server-only"/admin.ts import — both pull in the marker
// package that throws under tsx, and the CLI sync script runs there. Only
// ever imported by server code.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function serviceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY env vars",
    );
  }
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Rate-limited server-side ingestion of the public YAA events calendar
// (https://alumni.yale.edu/events — no public API/RSS; HTML teasers only).
// robots.txt does not disallow /events. The full calendar is ~8 pages and is
// fetched at ~1 request/second from the server — never per page load.
//
// Dedupe: (source='yaa', source_ref=<canonical event URL>) is a unique key —
// re-syncs upsert in place. YAA rows still upcoming that vanish from the feed
// (cancelled/removed) are swept after the run.

const BASE = "https://alumni.yale.edu";
const LIST_URL = `${BASE}/events`;
const UA =
  "PassportBot/1.0 (+https://alumnipassport.app; alumni event aggregation)";
const PAGE_DELAY_MS = 1000;
const MAX_PAGES = 15; // safety bound — feed currently ~8 pages / 70 events

export type YaaEvent = {
  title: string;
  url: string;
  starts_at: string; // ISO UTC
  ends_at: string | null;
  tz: string | null;
  venue: string | null;
  city: string;
  is_online: boolean;
  description: string | null;
  image_url: string | null;
};

// ---------- parsing ----------

function decodeEntities(s: string): string {
  // Squarespace JSON can double-encode (&amp;#39;) — run until stable.
  let prev: string;
  let out = s;
  do {
    prev = out;
    out = decodeOnce(prev);
  } while (out !== prev);
  return out;
}

function decodeOnce(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–");
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " "));

const pick = (row: string, cls: string) => {
  const m = row.match(
    new RegExp(`<span class="${cls}">([\\s\\S]*?)</span>`),
  );
  return m ? stripTags(m[1]).trim() : null;
};

// Local wall-clock in an IANA zone → UTC Date (one-pass; fine outside the
// ~2 DST-edge hours per year).
function zonedToUtc(localIso: string, timeZone: string): Date | null {
  const guess = new Date(`${localIso}Z`);
  if (Number.isNaN(guess.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(guess);
  } catch {
    return null;
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const wallAsUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  return new Date(guess.getTime() - (wallAsUtc - guess.getTime()));
}

// "City, ST" → canonical metro name where we have one; otherwise the raw
// city, so nothing is silently dropped.
const CITY_ALIASES: Record<string, string> = {
  "new york": "New York",
  brooklyn: "New York",
  queens: "New York",
  bronx: "New York",
  manhattan: "New York",
  "jersey city": "New York",
  boston: "Boston",
  cambridge: "Boston",
  somerville: "Boston",
  brookline: "Boston",
  chicago: "Chicago",
  evanston: "Chicago",
  "san francisco": "San Francisco",
  oakland: "San Francisco",
  berkeley: "San Francisco",
  "palo alto": "San Francisco",
  "los angeles": "Los Angeles",
  "santa monica": "Los Angeles",
  pasadena: "Los Angeles",
  washington: "Washington DC",
  "washington dc": "Washington DC",
  arlington: "Washington DC",
  alexandria: "Washington DC",
  bethesda: "Washington DC",
  "silver spring": "Washington DC",
  rockville: "Washington DC",
  morristown: "New York",
  newark: "New York",
  "costa mesa": "Los Angeles",
  tustin: "Los Angeles",
  irvine: "Los Angeles",
  "newport beach": "Los Angeles",
  seattle: "Seattle",
  philadelphia: "Philadelphia",
  atlanta: "Atlanta",
  austin: "Austin",
  denver: "Denver",
  miami: "Miami",
  "coral gables": "Miami",
  "new haven": "New Haven",
  "san diego": "San Diego",
  "la jolla": "San Diego",
  dallas: "Dallas",
  houston: "Houston",
  minneapolis: "Minneapolis",
  "st paul": "Minneapolis",
  portland: "Portland",
  nashville: "Nashville",
  pittsburgh: "Pittsburgh",
  detroit: "Detroit",
  phoenix: "Phoenix",
  "st louis": "St. Louis",
  "st. louis": "St. Louis",
  baltimore: "Baltimore",
  providence: "Providence",
  raleigh: "Raleigh",
  durham: "Raleigh",
  "salt lake city": "Salt Lake City",
  "las vegas": "Las Vegas",
  "new orleans": "New Orleans",
  charlotte: "Charlotte",
};

function normalizeCity(venue: string | null): {
  city: string;
  isOnline: boolean;
} {
  if (!venue) return { city: "Online", isOnline: true };
  const v = venue.trim();
  if (/^(online|virtual|zoom|webinar|remote)$/i.test(v)) {
    return { city: "Online", isOnline: true };
  }
  // "City, ST" → city part; otherwise whole string is the city.
  const cityPart = v.split(",")[0]?.trim() ?? v;
  const key = cityPart.toLowerCase().replace(/\./g, "");
  return { city: CITY_ALIASES[key] ?? cityPart, isOnline: false };
}

function parsePage(html: string): YaaEvent[] {
  const rows = html.split('<li class="views-row results-row">').slice(1);
  const out: YaaEvent[] = [];
  for (const row of rows) {
    const cta = row.match(/f--cta-title[\s\S]*?<a href="([^"]+)">([\s\S]*?)<\/a>/);
    const start = pick(row, "start");
    if (!cta || !start) continue;

    const href = decodeEntities(cta[1]);
    const url = href.startsWith("/") ? `${BASE}${href}` : href;
    const title = decodeEntities(cta[2].replace(/<[^>]+>/g, "")).trim();
    const tz = pick(row, "timezone") ?? "America/New_York";
    const startsAt = zonedToUtc(start, tz);
    if (!startsAt) continue;
    const end = pick(row, "end");
    const endsAt = end ? zonedToUtc(end, tz) : null;
    const venue = pick(row, "venue") ?? pickField(row, "f--event-venue");
    const { city, isOnline } = normalizeCity(venue);
    const rawDesc = pick(row, "description");
    const description = rawDesc
      ? rawDesc.replace(/\s+/g, " ").slice(0, 1200)
      : null;
    // Teaser <img> is a Drupal image derivative (320x180); src is root-relative
    // and entity-encoded (&amp; in the itok query).
    const img = row.match(/<img[^>]+src="([^"]+)"/);
    const image_url = img?.[1]
      ? decodeEntities(img[1]).startsWith("/")
        ? `${BASE}${decodeEntities(img[1])}`
        : decodeEntities(img[1])
      : null;

    out.push({
      title,
      url,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt ? endsAt.toISOString() : null,
      tz,
      venue: isOnline ? null : venue,
      city,
      is_online: isOnline,
      description,
      image_url,
    });
  }
  return out;
}

// Venue is inside <div class="f--field f--event-venue"><div class="field__item">X</div>
function pickField(row: string, fieldCls: string): string | null {
  const m = row.match(
    new RegExp(`${fieldCls}[\\s\\S]*?field__item[^>]*>([\\s\\S]*?)</div>`),
  );
  return m ? stripTags(m[1]).trim() : null;
}

// ---------- sync ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function syncYaaEvents(): Promise<{
  fetched: number;
  upserted: number;
  swept: number;
  pages: number;
}> {
  const events: YaaEvent[] = [];
  let pages = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${LIST_URL}?page=${page}`, {
      headers: { "User-Agent": UA, Accept: "text/html" },
    });
    if (!res.ok) break;
    const found = parsePage(await res.text());
    pages = page + 1;
    if (found.length === 0) break;
    events.push(...found);
    await sleep(PAGE_DELAY_MS);
  }

  // Events missing a teaser image get one fetch of the detail page for
  // og:image — only the imageless few, so this stays light.
  for (const e of events) {
    if (e.image_url) continue;
    try {
      const res = await fetch(e.url, {
        headers: { "User-Agent": UA, Accept: "text/html" },
      });
      if (res.ok) {
        const html = await res.text();
        const og = html.match(/<meta property="og:image" content="([^"]+)"/);
        if (og) e.image_url = decodeEntities(og[1]);
      }
    } catch {
      // Keep the event; it just renders the photo fallback.
    }
    await sleep(PAGE_DELAY_MS);
  }

  const supabase = serviceClient();

  // Dedupe within the run (same event can repeat across pager boundaries).
  const byRef = new Map<string, (typeof events)[number]>();
  for (const e of events) byRef.set(e.url, e);

  const rows = [...byRef.values()].map((e) => ({
    city: e.city,
    title: e.title,
    description: e.description,
    starts_at: e.starts_at,
    ends_at: e.ends_at,
    tz: e.tz,
    neighborhood: null,
    venue: e.venue,
    url: e.url,
    tags: e.is_online ? ["online"] : [],
    source: "yaa",
    source_ref: e.url,
    is_online: e.is_online,
    image_url: e.image_url,
    synced_at: new Date().toISOString(),
  }));

  const { upserted, swept } = await upsertAndSweep(supabase, "yaa", rows);
  return { fetched: events.length, upserted, swept, pages };
}

// Upsert rows for one source, then remove that source's upcoming events that
// no longer appear in the feed (cancelled/removed). Past events are left —
// every consumer already filters them out.
async function upsertAndSweep(
  supabase: SupabaseClient,
  source: string,
  rows: Record<string, unknown>[],
): Promise<{ upserted: number; swept: number }> {
  let upserted = 0;
  if (rows.length) {
    const { error } = await supabase
      .from("events")
      .upsert(rows, { onConflict: "source,source_ref" });
    if (error) throw new Error(`upsert failed: ${error.message}`);
    upserted = rows.length;
  }

  const seen = new Set(rows.map((r) => r.source_ref as string));
  const { data: stale } = await supabase
    .from("events")
    .select("id,source_ref")
    .eq("source", source)
    .gte("starts_at", new Date().toISOString());
  const staleIds = (stale ?? [])
    .filter((r) => !seen.has(r.source_ref))
    .map((r) => r.id);
  if (staleIds.length) {
    await supabase.from("events").delete().in("id", staleIds);
  }
  return { upserted, swept: staleIds.length };
}

// ---------- regional club sites (Squarespace JSON feed) ----------

// Yale Club NYC has no public events page (member-gated). The Squarespace
// clubs expose structured JSON at /events?format=json — no HTML scraping
// needed, ~1 request per club.
const CLUB_SITES: { source: string; city: string; base: string }[] = [
  { source: "yalesf", city: "San Francisco", base: "https://yalesf.org" },
  { source: "yaleboston", city: "Boston", base: "https://www.yale.boston" },
  { source: "yalechicago", city: "Chicago", base: "https://www.yalechicago.org" },
];

type SquarespaceItem = {
  title?: string;
  startDate?: number;
  endDate?: number;
  fullUrl?: string;
  excerpt?: string;
  assetUrl?: string;
  location?: {
    addressTitle?: string;
    addressLine1?: string;
    addressLine2?: string;
  };
};

export async function syncClubEvents(): Promise<
  { source: string; fetched: number; upserted: number; swept: number }[]
> {
  const supabase = serviceClient();
  const results = [];

  for (const club of CLUB_SITES) {
    let items: SquarespaceItem[] = [];
    try {
      const res = await fetch(`${club.base}/events?format=json`, {
        headers: { "User-Agent": UA, Accept: "application/json" },
      });
      if (res.ok) {
        const json = (await res.json()) as { upcoming?: SquarespaceItem[] };
        items = json.upcoming ?? [];
      }
    } catch {
      // Club site unreachable — leave its existing events in place.
    }

    const rows = items
      .filter((i) => i.title && i.startDate && i.fullUrl)
      .map((i) => {
        const url = `${club.base}${i.fullUrl}`;
        const loc = i.location;
        const venue = [loc?.addressTitle, loc?.addressLine1]
          .filter(Boolean)
          .join(", ");
        return {
          city: club.city,
          title: decodeEntities(i.title!).trim(),
          description: i.excerpt
            ? stripTags(i.excerpt).replace(/\s+/g, " ").slice(0, 1200)
            : null,
          starts_at: new Date(i.startDate!).toISOString(),
          ends_at: i.endDate ? new Date(i.endDate).toISOString() : null,
          tz: null,
          neighborhood: null,
          venue: venue || null,
          url,
          tags: ["club"],
          source: club.source,
          source_ref: url,
          is_online: false,
          image_url: i.assetUrl ?? null,
          synced_at: new Date().toISOString(),
        };
      });

    const { upserted, swept } = await upsertAndSweep(
      supabase,
      club.source,
      rows,
    );
    results.push({
      source: club.source,
      fetched: items.length,
      upserted,
      swept,
    });
    await sleep(PAGE_DELAY_MS);
  }

  return results;
}
