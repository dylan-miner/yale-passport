-- Event thumbnail images (YAA teaser images, Squarespace asset URLs).
alter table public.events
  add column if not exists image_url text;
