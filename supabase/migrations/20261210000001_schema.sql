-- SNAPROOM core schema
-- All tables live in `public` with Row Level Security enabled.
-- Ownership is always derived from auth.uid(); the frontend is never trusted.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- URL-safe random token (used for invite codes and share links).
create or replace function public.random_token(n_bytes int default 24)
returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(n_bytes), 'base64'), '+/=', '-_');
$$;

-- True for the service role / direct DB connections; false for anon and signed-in users.
-- (Never test the current role name inside SECURITY DEFINER functions: it is always the definer.)
create or replace function public.is_trusted_context()
returns boolean language sql stable set search_path = '' as $$
  select (auth.uid() is null and coalesce(auth.role(), '') not in ('anon', 'authenticated'))
      -- set (transaction-locally) only by our own SECURITY DEFINER functions below
      or coalesce(current_setting('snaproom.internal', true), '') = 'on';
$$;

create or replace function public.internal_on()
returns void language sql volatile set search_path = '' as $$
  select set_config('snaproom.internal', 'on', true);
$$;
create or replace function public.internal_off()
returns void language sql volatile set search_path = '' as $$
  select set_config('snaproom.internal', '', true);
$$;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  display_name text not null default '' check (char_length(display_name) <= 60),
  avatar_path text check (avatar_path is null or char_length(avatar_path) <= 300),
  bio text not null default '' check (char_length(bio) <= 280),
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create the profile row when a user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  base text;
  candidate text;
  i int := 0;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)), '[^a-zA-Z0-9_.]', '', 'g'));
  if char_length(base) < 3 then base := 'snapper'; end if;
  base := left(base, 18);
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate) loop
    i := i + 1;
    candidate := base || floor(random() * 9000 + 1000)::int::text;
    exit when i > 20;
  end loop;
  insert into public.profiles (id, username, display_name)
  values (new.id, candidate, left(coalesce(new.raw_user_meta_data ->> 'display_name', base), 60));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users may not promote themselves to admin.
create or replace function public.protect_profile_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_admin is distinct from old.is_admin and not public.is_trusted_context() then
    raise exception 'is_admin cannot be changed';
  end if;
  return new;
end $$;
create trigger profiles_protect_admin before update on public.profiles
  for each row execute function public.protect_profile_admin();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------------------
-- Generic per-user rate limit (counts recent rows of the given table)
-- ---------------------------------------------------------------------------
create or replace function public.enforce_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner_col text := tg_argv[0];
  max_rows int := tg_argv[1]::int;
  window_interval interval := tg_argv[2]::interval;
  owner_id uuid;
  recent int;
begin
  execute format('select ($1).%I', owner_col) into owner_id using new;
  if owner_id is null then return new; end if;
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - $2',
                 tg_table_schema, tg_table_name, owner_col)
    into recent using owner_id, window_interval;
  if recent >= max_rows then
    raise exception 'Rate limit exceeded, please slow down' using errcode = 'P0429';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Photo projects (saved strips / custom booth designs / room strips)
-- ---------------------------------------------------------------------------
create table public.photo_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default 'Untitled memory' check (char_length(title) between 1 and 80),
  kind text not null default 'strip' check (kind in ('strip', 'custom', 'room')),
  theme_id text check (char_length(theme_id) <= 40),
  room_id uuid,
  design jsonb not null check (jsonb_typeof(design) = 'object' and pg_column_size(design) < 512000),
  photo_count int not null default 0 check (photo_count between 0 and 24),
  export_path text,
  thumb_path text,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index photo_projects_owner_updated_idx on public.photo_projects (owner_id, updated_at desc);
create index photo_projects_room_idx on public.photo_projects (room_id) where room_id is not null;
create trigger photo_projects_updated_at before update on public.photo_projects
  for each row execute function public.set_updated_at();
create trigger photo_projects_rate before insert on public.photo_projects
  for each row execute function public.enforce_rate_limit('owner_id', '120', '1 hour');

-- Individual photographs owned by a user (stored in the private `photos` bucket).
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  project_id uuid references public.photo_projects (id) on delete set null,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  thumb_path text check (char_length(thumb_path) <= 300),
  width int check (width between 1 and 10000),
  height int check (height between 1 and 10000),
  source text not null default 'camera' check (source in ('camera', 'upload')),
  created_at timestamptz not null default now()
);
create index photos_owner_created_idx on public.photos (owner_id, created_at desc);
create index photos_project_idx on public.photos (project_id) where project_id is not null;
create trigger photos_rate before insert on public.photos
  for each row execute function public.enforce_rate_limit('owner_id', '600', '1 hour');

-- ---------------------------------------------------------------------------
-- Personal templates
-- ---------------------------------------------------------------------------
create table public.custom_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'custom',
  design jsonb not null check (jsonb_typeof(design) = 'object' and pg_column_size(design) < 512000),
  preview_path text,
  source_community_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index custom_templates_owner_idx on public.custom_templates (owner_id, updated_at desc);
create trigger custom_templates_updated_at before update on public.custom_templates
  for each row execute function public.set_updated_at();
create trigger custom_templates_rate before insert on public.custom_templates
  for each row execute function public.enforce_rate_limit('owner_id', '60', '1 hour');

-- Saved signature styles
create table public.signature_styles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  style jsonb not null check (jsonb_typeof(style) = 'object' and pg_column_size(style) < 8000),
  created_at timestamptz not null default now()
);
create index signature_styles_owner_idx on public.signature_styles (owner_id, created_at desc);
create trigger signature_styles_rate before insert on public.signature_styles
  for each row execute function public.enforce_rate_limit('owner_id', '60', '1 hour');

-- ---------------------------------------------------------------------------
-- Community templates (published snapshots; the original is never modified by others)
-- ---------------------------------------------------------------------------
create table public.community_templates (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  source_template_id uuid references public.custom_templates (id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 500),
  category text not null check (category in ('korean','vintage','retro','minimalist','friendship','birthday','romantic','scrapbook','film','seasonal','custom')),
  design jsonb not null check (jsonb_typeof(design) = 'object' and pg_column_size(design) < 512000),
  preview_path text not null check (char_length(preview_path) <= 300),
  visibility text not null default 'public' check (visibility in ('public', 'unlisted')),
  status text not null default 'published' check (status in ('published', 'hidden', 'removed')),
  is_featured boolean not null default false,
  use_count int not null default 0,
  favorite_count int not null default 0,
  report_count int not null default 0,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index community_templates_recent_idx on public.community_templates (published_at desc) where status = 'published' and visibility = 'public';
create index community_templates_popular_idx on public.community_templates (use_count desc) where status = 'published' and visibility = 'public';
create index community_templates_category_idx on public.community_templates (category, published_at desc) where status = 'published';
create index community_templates_creator_idx on public.community_templates (creator_id);
create index community_templates_search_idx on public.community_templates using gin (to_tsvector('simple', name || ' ' || description));
create trigger community_templates_updated_at before update on public.community_templates
  for each row execute function public.set_updated_at();
create trigger community_templates_rate before insert on public.community_templates
  for each row execute function public.enforce_rate_limit('creator_id', '20', '1 day');

alter table public.custom_templates
  add constraint custom_templates_source_fk foreign key (source_community_id)
  references public.community_templates (id) on delete set null;

-- Creators may edit text/category/visibility of their own published template, but
-- never the moderation fields or counters.
create or replace function public.protect_community_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_trusted_context() or public.is_admin() then
    return new;
  end if;
  new.creator_id := old.creator_id;
  new.is_featured := old.is_featured;
  new.use_count := old.use_count;
  new.favorite_count := old.favorite_count;
  new.report_count := old.report_count;
  new.published_at := old.published_at;
  -- A creator may hide their own template, but may not restore one removed by moderation.
  if old.status = 'removed' then new.status := 'removed'; end if;
  if new.status = 'removed' and old.status <> 'removed' then new.status := old.status; end if;
  return new;
end $$;
create trigger community_templates_protect before update on public.community_templates
  for each row execute function public.protect_community_fields();

create or replace function public.protect_community_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_trusted_context() then return new; end if;
  new.creator_id := auth.uid();
  new.is_featured := false;
  new.use_count := 0;
  new.favorite_count := 0;
  new.report_count := 0;
  new.status := 'published';
  new.published_at := now();
  return new;
end $$;
create trigger community_templates_protect_insert before insert on public.community_templates
  for each row execute function public.protect_community_insert();

create table public.template_favorites (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  template_id uuid not null references public.community_templates (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, template_id)
);
create index template_favorites_template_idx on public.template_favorites (template_id);

create or replace function public.sync_favorite_count()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.internal_on();
  if tg_op = 'INSERT' then
    update public.community_templates set favorite_count = favorite_count + 1 where id = new.template_id;
  else
    update public.community_templates set favorite_count = greatest(favorite_count - 1, 0) where id = old.template_id;
  end if;
  perform public.internal_off();
  return null;
end $$;
create trigger template_favorites_count after insert or delete on public.template_favorites
  for each row execute function public.sync_favorite_count();

create table public.template_reports (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.community_templates (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('inappropriate','spam','copyright','offensive','other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open','dismissed','actioned')),
  created_at timestamptz not null default now(),
  unique (template_id, reporter_id)
);
create index template_reports_status_idx on public.template_reports (status, created_at desc);
create index template_reports_reporter_idx on public.template_reports (reporter_id, created_at desc);
create trigger template_reports_rate before insert on public.template_reports
  for each row execute function public.enforce_rate_limit('reporter_id', '20', '1 day');

-- Reports increment a counter; 3 distinct reports auto-hide a template pending review.
create or replace function public.handle_new_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.internal_on();
  update public.community_templates
     set report_count = report_count + 1,
         status = case when report_count + 1 >= 3 and status = 'published' then 'hidden' else status end
   where id = new.template_id;
  perform public.internal_off();
  return null;
end $$;
create trigger template_reports_after after insert on public.template_reports
  for each row execute function public.handle_new_report();

-- ---------------------------------------------------------------------------
-- Shared rooms
-- ---------------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  invite_code text not null unique default public.random_token(12),
  is_locked boolean not null default false,
  members_can_upload boolean not null default true,
  max_members int not null default 12 check (max_members between 2 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rooms_owner_idx on public.rooms (owner_id);
create trigger rooms_updated_at before update on public.rooms
  for each row execute function public.set_updated_at();
create trigger rooms_rate before insert on public.rooms
  for each row execute function public.enforce_rate_limit('owner_id', '20', '1 hour');

alter table public.photo_projects
  add constraint photo_projects_room_fk foreign key (room_id) references public.rooms (id) on delete set null;

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_members_user_idx on public.room_members (user_id);

create table public.room_photos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  uploader_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  thumb_path text check (char_length(thumb_path) <= 300),
  width int, height int,
  caption text not null default '' check (char_length(caption) <= 120),
  created_at timestamptz not null default now()
);
create index room_photos_room_idx on public.room_photos (room_id, created_at desc);
create index room_photos_uploader_idx on public.room_photos (uploader_id, created_at desc);
create trigger room_photos_rate before insert on public.room_photos
  for each row execute function public.enforce_rate_limit('uploader_id', '300', '1 hour');

-- Membership checks used by RLS (security definer avoids recursive RLS on room_members).
create or replace function public.is_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.room_members where room_id = p_room and user_id = auth.uid());
$$;
create or replace function public.is_room_owner(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms where id = p_room and owner_id = auth.uid());
$$;

-- Owner is automatically a member.
create or replace function public.handle_new_room()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.room_members (room_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger rooms_after_insert after insert on public.rooms
  for each row execute function public.handle_new_room();

-- Members can only upload while the room allows it.
create or replace function public.check_room_upload()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = new.room_id;
  if r.owner_id <> new.uploader_id and not r.members_can_upload then
    raise exception 'Uploads are disabled in this room';
  end if;
  return new;
end $$;
create trigger room_photos_check before insert on public.room_photos
  for each row execute function public.check_room_upload();

-- Join a room using its invite code (the only way to become a member).
create or replace function public.join_room(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.rooms; n int;
begin
  if auth.uid() is null then raise exception 'Sign in to join a room'; end if;
  select * into r from public.rooms where invite_code = p_code;
  if not found then raise exception 'This invitation is invalid or has been reset'; end if;
  if exists (select 1 from public.room_members where room_id = r.id and user_id = auth.uid()) then
    return r.id;
  end if;
  if r.is_locked then raise exception 'This room is locked by its owner'; end if;
  select count(*) into n from public.room_members where room_id = r.id;
  if n >= r.max_members then raise exception 'This room is full'; end if;
  insert into public.room_members (room_id, user_id, role) values (r.id, auth.uid(), 'member');
  return r.id;
end $$;

-- Preview a room before joining (name + owner only).
create or replace function public.preview_room_invite(p_code text)
returns table (room_id uuid, name text, owner_name text, member_count int, is_locked boolean, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, coalesce(nullif(p.display_name, ''), p.username),
         (select count(*)::int from public.room_members m where m.room_id = r.id),
         r.is_locked,
         exists (select 1 from public.room_members m where m.room_id = r.id and m.user_id = auth.uid())
    from public.rooms r join public.profiles p on p.id = r.owner_id
   where r.invite_code = p_code and auth.uid() is not null;
$$;

create or replace function public.reset_room_invite(p_room uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not public.is_room_owner(p_room) then raise exception 'Only the room owner can reset invitations'; end if;
  code := public.random_token(12);
  update public.rooms set invite_code = code where id = p_room;
  return code;
end $$;

-- ---------------------------------------------------------------------------
-- Share links (QR codes). Tokens are opaque; resolution happens in the `share` edge function.
-- ---------------------------------------------------------------------------
create table public.shared_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  token text not null unique default public.random_token(24),
  target_type text not null check (target_type in ('project', 'room')),
  project_id uuid references public.photo_projects (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete cascade,
  access text not null default 'public' check (access in ('public', 'signed_in')),
  allow_download boolean not null default false,
  include_photos boolean not null default true,
  expires_at timestamptz,
  revoked_at timestamptz,
  view_count int not null default 0,
  created_at timestamptz not null default now(),
  check ((target_type = 'project' and project_id is not null and room_id is null)
      or (target_type = 'room' and room_id is not null and project_id is null))
);
create index shared_links_owner_idx on public.shared_links (owner_id, created_at desc);
create index shared_links_project_idx on public.shared_links (project_id) where project_id is not null;
create index shared_links_room_idx on public.shared_links (room_id) where room_id is not null;
create trigger shared_links_rate before insert on public.shared_links
  for each row execute function public.enforce_rate_limit('owner_id', '60', '1 hour');

-- The owner must own the project (or be a member of the room) they share.
create or replace function public.check_shared_link_target()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_trusted_context() then return new; end if;
  new.owner_id := auth.uid();
  if tg_op = 'UPDATE' then
    -- only revocation / expiry / permissions may change
    new.token := old.token; new.target_type := old.target_type;
    new.project_id := old.project_id; new.room_id := old.room_id; new.view_count := old.view_count;
    return new;
  end if;
  if new.target_type = 'project' and not exists (
      select 1 from public.photo_projects where id = new.project_id and owner_id = auth.uid()) then
    raise exception 'You can only share your own creations';
  end if;
  if new.target_type = 'room' and not exists (
      select 1 from public.rooms where id = new.room_id and owner_id = auth.uid()) then
    raise exception 'Only the room owner can share the room gallery';
  end if;
  new.view_count := 0;
  new.revoked_at := null;
  return new;
end $$;
create trigger shared_links_check before insert or update on public.shared_links
  for each row execute function public.check_shared_link_target();

-- ---------------------------------------------------------------------------
-- Community helpers
-- ---------------------------------------------------------------------------
-- Copy a community template into the caller's personal library. The original is untouched.
create or replace function public.use_community_template(p_template uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.community_templates; new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to use templates'; end if;
  select * into t from public.community_templates
   where id = p_template and (status = 'published' or creator_id = auth.uid());
  if not found then raise exception 'Template not available'; end if;
  insert into public.custom_templates (owner_id, name, description, category, design, preview_path, source_community_id)
  values (auth.uid(), left(t.name, 60), t.description, t.category, t.design, null, t.id)
  returning id into new_id;
  if t.creator_id <> auth.uid() then
    perform public.internal_on();
    update public.community_templates set use_count = use_count + 1 where id = t.id;
    perform public.internal_off();
  end if;
  return new_id;
end $$;

-- Public, read-only creator info for community cards (no private fields).
create or replace view public.community_feed with (security_invoker = true) as
  select c.id, c.name, c.description, c.category, c.preview_path, c.is_featured, c.use_count,
         c.favorite_count, c.published_at, c.creator_id, c.visibility, c.status, c.design,
         p.username as creator_username,
         coalesce(nullif(p.display_name, ''), p.username) as creator_name,
         p.avatar_path as creator_avatar_path,
         -- trending score: recent uses and favourites decay over ~a week
         (c.use_count * 2 + c.favorite_count * 3)::float
           / power(extract(epoch from (now() - c.published_at)) / 86400.0 + 2, 1.3) as trending_score
    from public.community_templates c
    join public.profiles p on p.id = c.creator_id;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.photo_projects enable row level security;
alter table public.photos enable row level security;
alter table public.custom_templates enable row level security;
alter table public.signature_styles enable row level security;
alter table public.community_templates enable row level security;
alter table public.template_favorites enable row level security;
alter table public.template_reports enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_photos enable row level security;
alter table public.shared_links enable row level security;

-- profiles: readable by signed-in users (public identity only); writable by self.
create policy "profiles readable by authenticated" on public.profiles
  for select to authenticated using (true);
create policy "profiles readable by anon for published creators" on public.profiles
  for select to anon using (exists (select 1 from public.community_templates c
    where c.creator_id = profiles.id and c.status = 'published' and c.visibility = 'public'));
create policy "profiles update self" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- photo_projects: owner only.
create policy "projects owner select" on public.photo_projects
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "projects owner insert" on public.photo_projects
  for insert to authenticated with check (owner_id = (select auth.uid())
    and (room_id is null or public.is_room_member(room_id)));
create policy "projects owner update" on public.photo_projects
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and (room_id is null or public.is_room_member(room_id)));
create policy "projects owner delete" on public.photo_projects
  for delete to authenticated using (owner_id = (select auth.uid()));

-- photos: owner only.
create policy "photos owner select" on public.photos
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "photos owner insert" on public.photos
  for insert to authenticated with check (owner_id = (select auth.uid())
    and storage_path like (select auth.uid())::text || '/%');
create policy "photos owner update" on public.photos
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "photos owner delete" on public.photos
  for delete to authenticated using (owner_id = (select auth.uid()));

-- custom_templates: owner only.
create policy "templates owner all" on public.custom_templates
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- signature_styles: owner only.
create policy "signatures owner all" on public.signature_styles
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- community_templates: published ones are public; creators see their own; admins see all.
create policy "community read published" on public.community_templates
  for select to anon, authenticated using (status = 'published');
create policy "community read own" on public.community_templates
  for select to authenticated using (creator_id = (select auth.uid()) or (select public.is_admin()));
create policy "community insert own" on public.community_templates
  for insert to authenticated with check (creator_id = (select auth.uid())
    and preview_path like (select auth.uid())::text || '/%');
create policy "community update own or admin" on public.community_templates
  for update to authenticated using (creator_id = (select auth.uid()) or (select public.is_admin()))
  with check (creator_id = (select auth.uid()) or (select public.is_admin()));
create policy "community delete own or admin" on public.community_templates
  for delete to authenticated using (creator_id = (select auth.uid()) or (select public.is_admin()));

-- template_favorites: own rows only.
create policy "favorites own" on public.template_favorites
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- template_reports: reporters create/see their own; admins review.
create policy "reports insert own" on public.template_reports
  for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy "reports read own or admin" on public.template_reports
  for select to authenticated using (reporter_id = (select auth.uid()) or (select public.is_admin()));
create policy "reports admin update" on public.template_reports
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- rooms: members read; owner manages.
create policy "rooms member read" on public.rooms
  for select to authenticated using (owner_id = (select auth.uid()) or public.is_room_member(id));
create policy "rooms owner insert" on public.rooms
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "rooms owner update" on public.rooms
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "rooms owner delete" on public.rooms
  for delete to authenticated using (owner_id = (select auth.uid()));

-- room_members: members see each other; owner removes anyone; members can leave.
-- Inserts only happen through join_room() / the owner trigger (security definer).
create policy "room members read" on public.room_members
  for select to authenticated using (public.is_room_member(room_id));
create policy "room members delete" on public.room_members
  for delete to authenticated using (
    (user_id = (select auth.uid()) and role <> 'owner') or (public.is_room_owner(room_id) and role <> 'owner'));

-- room_photos: members read/upload; uploader or owner deletes.
create policy "room photos member read" on public.room_photos
  for select to authenticated using (public.is_room_member(room_id));
create policy "room photos member insert" on public.room_photos
  for insert to authenticated with check (uploader_id = (select auth.uid())
    and public.is_room_member(room_id) and storage_path like room_id::text || '/%');
create policy "room photos delete" on public.room_photos
  for delete to authenticated using (uploader_id = (select auth.uid()) or public.is_room_owner(room_id));

-- shared_links: owner only. Anonymous resolution goes through the edge function.
create policy "shared links owner all" on public.shared_links
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Table privileges: anon gets nothing it does not need.
revoke all on all tables in schema public from anon;
revoke execute on function public.internal_on(), public.internal_off() from anon, authenticated, public;
grant select on public.community_templates, public.community_feed to anon;
grant select (id, username, display_name, avatar_path, bio) on public.profiles to anon;
revoke execute on function public.join_room(text), public.reset_room_invite(uuid),
  public.use_community_template(uuid), public.preview_room_invite(text) from anon, public;
grant execute on function public.join_room(text), public.reset_room_invite(uuid),
  public.use_community_template(uuid), public.preview_room_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: room activity
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.room_photos, public.room_members, public.rooms;
alter table public.room_members replica identity full;
alter table public.room_photos replica identity full;
