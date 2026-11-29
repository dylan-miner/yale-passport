// Local curated photography (public/photos, free-license from Wikimedia
// Commons — see public/photos/CREDITS.md). Cities without a curated photo
// fall back to the Yale campus shot so the hero never renders empty.

const CITY_PHOTOS: Record<string, string> = {
  boston: "boston",
  "new york": "new-york",
  nyc: "new-york",
  chicago: "chicago",
  "san francisco": "san-francisco",
  "los angeles": "los-angeles",
  la: "los-angeles",
  seattle: "seattle",
  denver: "denver",
  "washington dc": "washington-dc",
  washington: "washington-dc",
  miami: "miami",
  philadelphia: "philadelphia",
  atlanta: "atlanta",
  austin: "austin",
  "new haven": "yale-campus",
};

export function cityPhoto(city: string | null | undefined): string {
  const key = (city ?? "").trim().toLowerCase();
  const slug = CITY_PHOTOS[key];
  return `/photos/${slug ?? "yale-campus"}.jpg`;
}

// Events without a feed image rotate deterministically through the curated
// photo set (hashed on id) — each card gets a different photo instead of
// repeating the same skyline.
const PHOTO_POOL = [...new Set(Object.values(CITY_PHOTOS))];

export function eventPhoto(e: { id: string; image_url: string | null }): string {
  if (e.image_url) return e.image_url;
  let h = 0;
  for (const ch of e.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `/photos/${PHOTO_POOL[h % PHOTO_POOL.length]}.jpg`;
}
