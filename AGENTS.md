# Passport — project notes

In-app concierge networking MVP for Yale alumni. Next.js 16 app lives in
`apps/web`. SMS/Twilio was removed from the roadmap — all interactions
(discovery, concierge, introductions, notifications) happen in-app; email
introductions are sent by the concierge via Resend.

## Product roadmap

- M1–M4 shipped: auth + onboarding + consents, directory/Discover, concierge
  (LLM + tools), double opt-in matching.
- M5 shipped: engagement events + privacy surfaces.
- M6 shipped: location intelligence — consent-gated detection, trip
  lifecycle, proactive concierge notices.
- M7 in progress: in-app notifications (bell + `/notifications`), email
  introductions via Resend (dual consent → concierge-sent joint intro →
  inbound reply threading → meeting lifecycle on Connect), de-SMS.
- Deferred: native mobile (background location, push), YAA aggregate
  reporting exports, real-Yale identity proofing.

## Deployments

- Vercel deploys automatically on `git push` to `main` (GitHub integration is
  already connected). Do NOT use the Vercel MCP for routine deployments — it
  requires an interactive email-verification flow. Only use Vercel MCP when
  strictly necessary, and warn the user before starting any auth flow.

## Commands (run inside apps/web)

- `npm run verify` — RLS + seed checks against the live Supabase project
- `npm run concierge:smoke` — end-to-end concierge test (route → engine →
  OpenAI → DB); needs the dev server running and OpenAI credits
- `npm run match:smoke` / `npm run location:smoke` / `npm run intro:smoke` —
  match lifecycle, trip lifecycle, and notification/email-intro HTTP smoke
  tests; need the dev server running
- `npm run seed` — idempotent synthetic data reset
- `npm run demo:user` — create/prep the personal demo account (real user,
  magic-link auth) from `PERSONAL_DEMO_EMAIL`; `-- --reset` clears that
  account's activity (matches, notifications, signals, concierge thread)
  while keeping profile + auth
- `npm run events:sync` — pull real YAA events from alumni.yale.edu/events
  into `events` (source='yaa', deduped on source_ref); also runs daily via
  Vercel cron → `/api/cron/sync-events` (needs `CRON_SECRET` env var)
- `npm run typecheck` / `npm run lint` / `npm run build`

## Conventions

- Supabase migrations are applied manually via the SQL Editor (idempotent
  files in `apps/web/supabase/migrations/`); there is no local CLI/db-url.
- `sb_secret_` service key is server-only (`src/lib/supabase/admin.ts`); all
  privileged writes go through server routes, never the LLM.
- Preview proxy origin for server actions is listed in
  `next.config.ts` (`serverActions.allowedOrigins`) — update it if the
  preview port changes.

## Email introductions (M7)

- Domains: production site is `alumnipassport.app` (sender
  `concierge@mail.alumnipassport.app`, verified in Resend). The Vercel URL
  `yale-passport.vercel.app` stays live — the Resend webhook points there.
  Auth callbacks use the request origin, so both domains work.
- `EMAIL_MODE=log` (local/dev/tests): intros are composed, stored, and
  logged but not sent — `intro_email_simulated` events only.
- `EMAIL_MODE=send` (prod): real sends via Resend with a hard policy matrix
  (`src/lib/email/policy.ts`): synthetic alums (`is_synthetic`) are NEVER
  emailed; synthetic↔synthetic intros simulate; mixed intros send a
  `[DEMO]`-labeled email to the allowlisted real side only; genuine joint
  sends require BOTH participants on `INTRO_ALLOWED_EMAILS`.
- `INTRO_ALLOWED_EMAILS`: comma-separated server-side allowlist of approved
  real recipients — set it before enabling send mode.
- Email sends require BOTH sides' per-match email consent (granted at
  request/accept time) AND the `email_intros` global consent. The
  `get_match_contact` RPC hides `personal_email` unless both hold.
- Inbound: `POST /api/webhooks/resend`, svix-signed (`RESEND_WEBHOOK_SECRET`),
  routed by `intro+<reply_token>@INTRO_INBOUND_DOMAIN`. Sender must be a
  match participant; `intro_messages` is never client-readable.
