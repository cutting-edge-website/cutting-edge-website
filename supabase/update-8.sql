-- Update 8: run once in Supabase (SQL Editor > New query > paste > Run). Safe to run twice.

-- 1. Photos can be tagged with a town and a service.
alter table public.photos add column if not exists town text;
alter table public.photos add column if not exists service text;

-- 2. Blog posts can carry a video (used by the salt delivery post).
alter table public.posts add column if not exists video_url text;

-- 3. Put the salt delivery post in the admin so you can edit or hide it there.
insert into public.posts (slug, title, excerpt, body, cover_url, video_url, towns, services, published, published_at)
values ('salt-delivery-before-the-storm', '96,000 lbs of salt delivered before the storm', 'Our salt storage is stocked so commercial lots and walks are covered from the first storm on.', 'We just took delivery of 96,000 pounds of rock salt, so our storage is stocked before the next storm rolls in.

## Why we stock up early
Having salt on hand means our trucks load up at our own yard and get straight back to work. Nobody waits on a delivery in the middle of a storm, and our commercial clients get the same response whether it''s the first snow or the tenth.

## What it''s for
- Pre-treating lots and walks before snow starts
- Salting after every plow
- Keeping entrances, sidewalks and loading areas safe

## Commercial properties only
Our snow and ice management is for businesses, HOAs, property managers and municipal sites. We don''t plow residential driveways.

Need snow coverage for your property this winter? [Request a snow contract](/services/snow-removal/) or call [216-282-3995](tel:+12162823995).',
  '/assets/media/s04.jpg', '/assets/media/s04.mp4', '{}', '{snow-removal,commercial-hoa}', true, '2026-12-05T12:00:00Z')
on conflict (slug) do nothing;

-- 4. Edits to the built-in clips and photos (caption, town, service, hide).
create table if not exists public.media_edits (
  id text primary key,
  caption text,
  town text,
  service text,
  hidden boolean not null default false,
  updated_at timestamptz
);
alter table public.media_edits enable row level security;
drop policy if exists "admin manages" on public.media_edits;
create policy "admin manages" on public.media_edits for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "public reads" on public.media_edits;
create policy "public reads" on public.media_edits for select to anon, authenticated using (true);
grant select on public.media_edits to anon, authenticated;
grant insert, update, delete on public.media_edits to authenticated;
