-- Cutting Edge website: one-time database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.
-- Safe to run again: it skips anything that already exists.

-- ---------- who is an admin ----------
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;
insert into public.admins (email) values ('charlie@cuttingedgecle.com') on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- leads (quote requests + referrals) ----------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null default 'quote' check (kind in ('quote', 'referral')),
  name text not null check (char_length(name) between 1 and 120),
  phone text check (char_length(phone) <= 40),
  email text check (char_length(email) <= 200),
  property_type text check (char_length(property_type) <= 60),
  address text check (char_length(address) <= 300),
  town text check (char_length(town) <= 80),
  best_time text check (char_length(best_time) <= 60),
  services text[] not null default '{}',
  weekly_plan boolean not null default false,
  message text check (char_length(message) <= 4000),
  source text check (char_length(source) <= 120),
  referrer_name text check (char_length(referrer_name) <= 120),
  referrer_phone text check (char_length(referrer_phone) <= 40),
  status text not null default 'New',
  notes text,
  updated_at timestamptz
);
alter table public.leads enable row level security;
drop policy if exists "visitors can submit" on public.leads;
create policy "visitors can submit" on public.leads for insert to anon, authenticated
  with check (status = 'New' and notes is null);
drop policy if exists "admin reads leads" on public.leads;
create policy "admin reads leads" on public.leads for select to authenticated using (public.is_admin());
drop policy if exists "admin updates leads" on public.leads;
create policy "admin updates leads" on public.leads for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin deletes leads" on public.leads;
create policy "admin deletes leads" on public.leads for delete to authenticated using (public.is_admin());
grant insert on public.leads to anon, authenticated;
grant select, update, delete on public.leads to authenticated;

-- ---------- site content ----------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  message text not null,
  link_url text,
  link_text text,
  starts_on date,
  ends_on date,
  active boolean not null default true
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  excerpt text,
  body text not null default '',
  cover_url text,
  video_url text,
  towns text[] not null default '{}',
  services text[] not null default '{}',
  seo_title text,
  seo_description text,
  published boolean not null default false,
  published_at timestamptz
);
create table if not exists public.towns (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  status text not null default 'core' check (status in ('core', 'growing')),
  intro text,
  hero_url text,
  side_url text,
  seo_title text,
  seo_description text,
  sort int not null default 100,
  active boolean not null default true
);
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null default 'work' check (kind in ('work', 'before_after')),
  url text not null,
  before_url text,
  caption text,
  town text,
  service text,
  sort int not null default 0,
  active boolean not null default true
);
create table if not exists public.page_seo (
  path text primary key,
  title text,
  description text,
  keyword text,
  updated_at timestamptz
);
create table if not exists public.settings (key text primary key, value text);
create table if not exists public.media_edits (id text primary key, caption text, town text, service text, hidden boolean not null default false, updated_at timestamptz);

do $$
declare t text;
begin
  foreach t in array array['announcements', 'posts', 'towns', 'photos', 'page_seo', 'media_edits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "admin manages" on public.%I', t);
    execute format('create policy "admin manages" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
drop policy if exists "public reads" on public.announcements;
create policy "public reads" on public.announcements for select to anon, authenticated using (active);
drop policy if exists "public reads" on public.posts;
create policy "public reads" on public.posts for select to anon, authenticated using (published);
drop policy if exists "public reads" on public.towns;
create policy "public reads" on public.towns for select to anon, authenticated using (active);
drop policy if exists "public reads" on public.photos;
create policy "public reads" on public.photos for select to anon, authenticated using (active);
drop policy if exists "public reads" on public.media_edits;
create policy "public reads" on public.media_edits for select to anon, authenticated using (true);
drop policy if exists "public reads" on public.page_seo;
create policy "public reads" on public.page_seo for select to anon, authenticated using (true);

alter table public.settings enable row level security;
drop policy if exists "admin only" on public.settings;
create policy "admin only" on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.settings to authenticated;

-- ---------- photo storage ----------
insert into storage.buckets (id, name, public) values ('site-photos', 'site-photos', true) on conflict (id) do nothing;
drop policy if exists "admin uploads photos" on storage.objects;
create policy "admin uploads photos" on storage.objects for insert to authenticated with check (bucket_id = 'site-photos' and public.is_admin());
drop policy if exists "admin reads photos" on storage.objects;
create policy "admin reads photos" on storage.objects for select to authenticated using (bucket_id = 'site-photos' and public.is_admin());
drop policy if exists "admin changes photos" on storage.objects;
create policy "admin changes photos" on storage.objects for update to authenticated using (bucket_id = 'site-photos' and public.is_admin());
drop policy if exists "admin deletes photos" on storage.objects;
create policy "admin deletes photos" on storage.objects for delete to authenticated using (bucket_id = 'site-photos' and public.is_admin());

-- ---------- the 18 towns you serve today ----------
insert into public.towns (slug, name, status, hero_url, side_url, sort) values
  ('pepper-pike', 'Pepper Pike', 'core', '/assets/img/towns/h0.jpg', '/assets/img/towns/s1.jpg', 0),
  ('orange', 'Orange', 'core', '/assets/img/towns/h1.jpg', '/assets/img/towns/q_redpatio.jpg', 1),
  ('solon', 'Solon', 'core', '/assets/img/towns/h2.jpg', '/assets/img/towns/s7.jpg', 2),
  ('shaker-heights', 'Shaker Heights', 'core', '/assets/img/towns/w_autumn.jpg', '/assets/img/towns/q_circle.jpg', 3),
  ('cleveland-heights', 'Cleveland Heights', 'core', '/assets/img/towns/h4.jpg', '/assets/img/towns/q_house.jpg', 4),
  ('university-heights', 'University Heights', 'core', '/assets/img/towns/w_boxwood.jpg', '/assets/img/towns/q_mower.jpg', 5),
  ('beachwood', 'Beachwood', 'core', '/assets/img/towns/h5.jpg', '/assets/img/towns/s3.jpg', 6),
  ('south-euclid', 'South Euclid', 'core', '/assets/img/towns/h7.jpg', '/assets/img/towns/q_pavers.jpg', 7),
  ('lyndhurst', 'Lyndhurst', 'core', '/assets/img/towns/h0.jpg', '/assets/img/towns/s1.jpg', 8),
  ('mayfield-heights', 'Mayfield Heights', 'core', '/assets/img/towns/h1.jpg', '/assets/img/towns/q_pond.jpg', 9),
  ('mayfield', 'Mayfield', 'core', '/assets/img/towns/h2.jpg', '/assets/img/towns/s7.jpg', 10),
  ('highland-heights', 'Highland Heights', 'core', '/assets/img/towns/h1.jpg', '/assets/img/towns/s7.jpg', 11),
  ('gates-mills', 'Gates Mills', 'core', '/assets/img/towns/h7.jpg', '/assets/img/towns/q_garden.jpg', 12),
  ('mentor', 'Mentor', 'growing', '/assets/img/towns/w_plow.jpg', '/assets/img/towns/q_stripes.jpg', 13),
  ('kirtland', 'Kirtland', 'growing', '/assets/img/towns/w_autumn.jpg', '/assets/img/towns/q_redpatio.jpg', 14),
  ('twinsburg', 'Twinsburg', 'growing', '/assets/img/towns/h7.jpg', '/assets/img/towns/q_mower.jpg', 15),
  ('macedonia', 'Macedonia', 'growing', '/assets/img/towns/h0.jpg', '/assets/img/towns/q_stripes.jpg', 16),
  ('hudson', 'Hudson', 'growing', '/assets/img/towns/h1.jpg', '/assets/img/towns/q_pavers.jpg', 17)
on conflict (slug) do nothing;

select 'Setup complete' as result;
