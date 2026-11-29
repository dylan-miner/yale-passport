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

- `EMAIL_MODE=log` (dev default): intros are composed, stored, and logged
  but not sent — `intro_email_simulated` events, never `intro_email_sent`.
- `EMAIL_MODE=send`: real sends via Resend. Recipients ending in `.test`
  (all seeded synthetic alums) are always simulated instead; setting
  `INTRO_ALLOWED_EMAILS` restricts real sends to a comma-separated
  allowlist.
- Email sends require BOTH sides' per-match email consent (granted at
  request/accept time) AND the `email_intros` global consent. The
  `get_match_contact` RPC hides `personal_email` unless both hold.
- Inbound: `POST /api/webhooks/resend`, svix-signed (`RESEND_WEBHOOK_SECRET`),
  routed by `intro+<reply_token>@INTRO_INBOUND_DOMAIN`. Sender must be a
  match participant; `intro_messages` is never client-readable.
- Real delivery needs manual Resend setup: API key, verified sending domain
  (SPF/DKIM/DMARC), inbound MX + webhook pointing at the deployed app.
  Dev works with `onboarding@resend.dev` sender (account-owner inbox only)
  and the Resend-managed `*.resend.app` receiving domain — zero DNS.
