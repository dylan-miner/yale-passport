// Passport headshot generator — creates AI portraits for synthetic alumni so
// directory cards aren't all initials avatars.
//
// Usage: npm run headshots   (loads .env.local via node --env-file)
//
// Generates one 1024px portrait per synthetic profile missing avatar_path via
// OpenAI's images API (gpt-image-1, with a dall-e-3 fallback if the org isn't
// verified for it yet), downscales to a 512px JPEG with sharp, uploads to the
// private `avatars` bucket as <profile_id>.jpg, and sets profiles.avatar_path.
//
// Requires OPENAI_API_KEY + SUPABASE_SECRET_KEY in .env.local.

import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const openaiKey = process.env.OPENAI_API_KEY;

if (!url || !secret || !openaiKey) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, or OPENAI_API_KEY (check .env.local)",
  );
  process.exit(1);
}

const supabase = createClient(url, secret, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: profiles, error } = await supabase
  .from("profiles")
  .select("id,full_name,grad_year,industry")
  .eq("is_synthetic", true)
  .is("avatar_path", null)
  .order("full_name");

if (error) {
  console.error("profiles query failed:", error.message);
  process.exit(1);
}

if (!profiles?.length) {
  console.log("No synthetic profiles missing a photo — nothing to do.");
  process.exit(0);
}

console.log(`Generating headshots for ${profiles.length} alumni…\n`);

const currentYear = new Date().getFullYear();

function promptFor(p) {
  const age = Math.max(22, Math.min(40, currentYear - p.grad_year + 22));
  const field = p.industry ? `, who works in ${p.industry}` : "";
  return (
    `Photorealistic professional headshot photograph of ${p.full_name}, ` +
    `a ${age}-year-old Yale University graduate${field}. ` +
    "Chest-up portrait, direct friendly gaze at the camera, natural confident " +
    "smile, soft window-lit studio lighting, clean warm neutral background " +
    "slightly out of focus, natural skin texture, business-casual attire. " +
    "Shot on an 85mm portrait lens at f/2.8. LinkedIn-style photo. " +
    "No text, no watermark, no logos."
  );
}

async function generateImage(prompt) {
  // chatgpt-image-latest is what this key's allowlist exposes; dall-e-3 kept
  // as a fallback for keys with broader access.
  for (const model of ["chatgpt-image-latest", "dall-e-3"]) {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        model === "chatgpt-image-latest"
          ? { model, prompt, size: "1024x1024", quality: "medium" }
          : { model, prompt, size: "1024x1024", quality: "standard" },
      ),
    });
    if (res.ok) {
      const json = await res.json();
      const b64 = json.data?.[0]?.b64_json;
      if (b64) return Buffer.from(b64, "base64");
      const imageUrl = json.data?.[0]?.url;
      if (imageUrl) {
        const img = await fetch(imageUrl);
        if (img.ok) return Buffer.from(await img.arrayBuffer());
      }
      return null;
    }
    const text = await res.text();
    // Only fall back on model/verification issues — anything else is fatal.
    if (res.status === 403 || res.status === 404 || /verified|model|exist/i.test(text)) {
      console.warn(`  ${model} unavailable (${res.status}) — trying next model`);
      continue;
    }
    throw new Error(`images API ${res.status}: ${text.slice(0, 300)}`);
  }
  return null;
}

let done = 0;
const failed = [];

for (const p of profiles) {
  process.stdout.write(`• ${p.full_name}… `);
  try {
    const raw = await generateImage(promptFor(p));
    if (!raw) throw new Error("no image returned");
    const jpeg = await sharp(raw)
      .resize(512, 512)
      .jpeg({ quality: 82 })
      .toBuffer();

    const path = `${p.id}.jpg`;
    const up = await supabase.storage
      .from("avatars")
      .upload(path, jpeg, { contentType: "image/jpeg", upsert: true });
    if (up.error) throw new Error(`upload: ${up.error.message}`);

    const upd = await supabase
      .from("profiles")
      .update({ avatar_path: path })
      .eq("id", p.id);
    if (upd.error) throw new Error(`update: ${upd.error.message}`);

    done++;
    console.log("ok");
  } catch (e) {
    failed.push(`${p.full_name}: ${e.message}`);
    console.log("FAILED");
  }
}

console.log(`\n${done}/${profiles.length} headshots generated.`);
if (failed.length) {
  console.log("\nFailures:");
  failed.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
