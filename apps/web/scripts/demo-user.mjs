// Personal demo account — creates/preps a real (non-synthetic) profile for
// one person, keyed to their real email. Auth is verified magic-link sign-in;
// no password is set and the account is never shared.
//
// Usage:
//   npm run demo:user             → create/update Dylan's profile + consents
//   npm run demo:user -- --email you@gmail.com --name "Jane Q. Yale" \
//       --year 2020               → create a second real demo account
//   npm run demo:user -- --reset [--email ...]  → wipe demo ACTIVITY (matches,
//                                   notifications, location signals, concierge
//                                   thread) but keep profile + auth user
//
// Requires in .env.local:
//   PERSONAL_DEMO_EMAIL=<real email for magic-link sign-in + intro delivery>
//   SUPABASE_SECRET_KEY, NEXT_PUBLIC_SUPABASE_URL

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const arg = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
};
const email = (
  arg("--email") ??
  process.env.PERSONAL_DEMO_EMAIL ??
  ""
).trim().toLowerCase();
const isDylan = email === process.env.PERSONAL_DEMO_EMAIL?.trim().toLowerCase();
const reset = process.argv.includes("--reset");

if (!url || !secret || !email) {
  console.error(
    "Need NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, and PERSONAL_DEMO_EMAIL (or --email) in .env.local",
  );
  process.exit(1);
}

const supabase = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Dylan's pre-onboarded profile — editable in the app afterward. Other emails
// get a minimal editable profile (name/year via --name / --year).
const PROFILE = isDylan
  ? {
      full_name: "Dylan Miner",
      grad_year: 2027,
      pronouns: "she/her",
      personal_email: email,
      phone_e164: null,
      home_city: "New Haven",
      current_city: "New Haven",
      industry: "Technology",
      company: "Yale University",
      role_title: "Student, Computer Science & Economics",
      linkedin_url: null,
      portfolio_url: null,
      interests: ["software", "startups", "product", "economics", "policy"],
      networking_goals: ["internships", "mentorship", "peer connections"],
      availability_text: "Weekday afternoons",
      work_history: [
        {
          title: "Student, Computer Science & Economics",
          company: "Yale University",
          start_year: 2023,
          end_year: null,
        },
        {
          title: "Software engineering intern",
          company: "Startup summer program",
          start_year: 2024,
          end_year: 2025,
        },
        {
          title: "Research assistant",
          company: "Yale Economics Department",
          start_year: 2023,
          end_year: 2024,
        },
      ],
      is_synthetic: false,
    }
  : {
      full_name: arg("--name") ?? email.split("@")[0],
      grad_year: Number(arg("--year") ?? 2027),
      pronouns: arg("--pronouns"),
      personal_email: email,
      phone_e164: null,
      home_city: "New Haven",
      current_city: "New Haven",
      industry: null,
      company: null,
      role_title: null,
      linkedin_url: null,
      portfolio_url: null,
      interests: [],
      networking_goals: [],
      availability_text: null,
      is_synthetic: false,
    };

// Consents: everything needed to demo discovery, travel detection, and email
// intros — but OUT of the public directory (privacy; toggleable in Profile).
const CONSENTS = {
  location_detection: true,
  directory_visibility: false,
  introductions: true,
  email_intros: true,
  yaa_sharing: false,
  share_phone: true,
  share_linkedin: true,
};

// ---------- auth user ----------
const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
let user = list?.users?.find((u) => u.email === email);
if (!user) {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true, // verified; sign-in is via magic link OTP
    user_metadata: { full_name: PROFILE.full_name },
  });
  if (error) {
    console.error(`Failed to create auth user: ${error.message}`);
    process.exit(1);
  }
  user = data.user;
  console.log(`Created auth user ${email} (${user.id}) — sign in via magic link`);
} else {
  console.log(`Auth user exists: ${email} (${user.id})`);
}

// ---------- profile ----------
const { data: profile, error: pErr } = await supabase
  .from("profiles")
  .upsert({ ...PROFILE, user_id: user.id }, { onConflict: "personal_email" })
  .select("id")
  .single();
if (pErr) {
  console.error(`Profile upsert failed: ${pErr.message}`);
  process.exit(1);
}
console.log(`Profile ready: ${PROFILE.full_name} (${profile.id})`);

// ---------- consents ----------
const consentRows = Object.entries(CONSENTS).map(([key, granted]) => ({
  profile_id: profile.id,
  key,
  granted,
}));
const { error: cErr } = await supabase
  .from("consents")
  .upsert(consentRows, { onConflict: "profile_id,key" });
if (cErr) {
  console.error(`Consent upsert failed: ${cErr.message}`);
  process.exit(1);
}
console.log(`Consents set: ${Object.keys(CONSENTS).join(", ")}`);

// ---------- reset demo activity (keep profile + auth) ----------
if (reset) {
  const pid = profile.id;
  const { data: myMatches } = await supabase
    .from("matches")
    .select("id")
    .or(`initiator_id.eq.${pid},counterpart_id.eq.${pid}`);
  const matchIds = (myMatches ?? []).map((m) => m.id);
  if (matchIds.length) {
    // introductions / conversations / intro_messages / notifications
    // cascade from the match delete.
    await supabase.from("matches").delete().in("id", matchIds);
  }
  await supabase.from("notifications").delete().eq("profile_id", pid);
  await supabase.from("location_signals").delete().eq("profile_id", pid);
  // Fresh concierge thread: next visit recreates it with the seeded welcome.
  const { data: convos } = await supabase
    .from("conversations")
    .select("id")
    .or(`profile_a.eq.${pid},profile_b.eq.${pid}`);
  const convoIds = (convos ?? []).map((c) => c.id);
  if (convoIds.length) {
    await supabase.from("conversations").delete().in("id", convoIds);
  }
  console.log(
    `Reset: ${matchIds.length} matches, notifications, signals, ${convoIds.length} conversations cleared`,
  );
}

console.log(
  `\nDone. Sign in at https://alumnipassport.app via magic link → ${email}`,
);
console.log(
  "For real intro delivery add this email to INTRO_ALLOWED_EMAILS (Vercel) and set EMAIL_MODE=send.",
);
