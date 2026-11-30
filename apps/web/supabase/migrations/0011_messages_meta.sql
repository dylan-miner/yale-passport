-- Repair: messages.meta exists in 0001_init.sql but the live messages table
-- was created before that column was added to the file. The concierge writes
-- tool-call metadata (alumni/event cards) to it; without it every concierge
-- message insert fails with PGRST204 → 500.
alter table public.messages
  add column if not exists meta jsonb not null default '{}';
