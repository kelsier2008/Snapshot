-- =============================================================================
-- SNAPROOM — Friends
--
-- Find people, send and answer friend requests, personal invitation links, blocks,
-- per-person privacy settings, pinned friends, friends' activity, room invitations
-- for friends, and the rules that connect all of it to The Message Booth.
--
-- Security model
--  * A friendship is one row per pair of people (enforced by a unique index on the
--    unordered pair). It is a friendship only once its status is 'accepted'.
--  * Every change goes through SECURITY DEFINER functions that take the caller from
--    auth.uid(): nobody can accept on someone else's behalf, flip a status, or
--    create a row directly. Clients can only read rows they are part of.
--  * Invitation links are random 32-character tokens. Only their SHA-256 hash is
--    stored; links expire and can be turned off, and using one only *sends a
--    request* — it never creates a friendship by itself.
--  * Profiles are no longer listable by every signed-in user. You can list someone
--    when you are related to them (friends, a request, a chat, a room), when they
--    chose to appear in search, or when they publish community templates. A profile
--    page by exact username also works unless they hid themselves from search.
--  * Blocks hide both people from each other's search, suggestions and profile,
--    remove any friendship or request, and stop one-to-one messages.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Profiles: a short public SNAPROOM ID (e.g. K7Q29XZM). The ID and the join date
-- can't be edited by the user.
-- ---------------------------------------------------------------------------
alter table public.profiles add column snap_id text;

create or replace function public.new_snap_id()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  candidate text;
begin
  loop
    bytes := extensions.gen_random_bytes(8);
    candidate := '';
    for i in 0..7 loop
      candidate := candidate || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where snap_id = candidate);
  end loop;
  return candidate;
end $$;

update public.profiles set snap_id = public.new_snap_id() where snap_id is null;
alter table public.profiles alter column snap_id set not null;
alter table public.profiles add constraint profiles_snap_id_key unique (snap_id);
alter table public.profiles add constraint profiles_snap_id_check check (snap_id ~ '^[A-HJ-NP-Z2-9]{8}$');

create or replace function public.profiles_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.snap_id is null then new.snap_id := public.new_snap_id(); end if;
  elsif not public.is_trusted_context() then
    new.snap_id := old.snap_id;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger profiles_before_write before insert or update on public.profiles
  for each row execute function public.profiles_before_write();

-- ---------------------------------------------------------------------------
-- Privacy settings: one row per person, created with the profile
-- ---------------------------------------------------------------------------
create table public.user_privacy_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- everyone: appear in search by name, username and ID
  -- username: only someone who types your exact username or SNAPROOM ID finds you
  -- nobody:   not in search at all (invitation links and people you know still work)
  discoverability text not null default 'username' check (discoverability in ('everyone', 'username', 'nobody')),
  -- who may start a new conversation with you or invite you to a group
  messaging_permission text not null default 'friends' check (messaging_permission in ('everyone', 'friends', 'nobody')),
  -- whether friends see your activity (new strips, published templates, ...)
  activity_visibility text not null default 'nobody' check (activity_visibility in ('friends', 'nobody')),
  -- contacts: friends and people you share a chat with; friends: friends only; nobody
  online_status_visibility text not null default 'contacts' check (online_status_visibility in ('contacts', 'friends', 'nobody')),
  updated_at timestamptz not null default now()
);
create trigger user_privacy_settings_updated_at before update on public.user_privacy_settings
  for each row execute function public.set_updated_at();

-- Existing accounts keep what they had chosen before this migration.
insert into public.user_privacy_settings (user_id, discoverability, messaging_permission, online_status_visibility)
select p.id,
       case when coalesce(np.discoverable, true) then 'username' else 'nobody' end,
       case when coalesce(np.discoverable, true) then 'everyone' else 'friends' end,
       case when coalesce(up.share_presence, true) then 'contacts' else 'nobody' end
  from public.profiles p
  left join public.notification_prefs np on np.user_id = p.id
  left join public.user_presence up on up.user_id = p.id
on conflict (user_id) do nothing;

comment on column public.notification_prefs.discoverable is 'Deprecated: see user_privacy_settings.discoverability and messaging_permission.';
comment on column public.user_presence.share_presence is 'Deprecated: see user_privacy_settings.online_status_visibility.';

create or replace function public.profiles_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_privacy_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  return null;
end $$;
create trigger profiles_after_insert after insert on public.profiles
  for each row execute function public.profiles_after_insert();

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------
create table public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

create or replace function public.has_blocked(p_blocker uuid, p_blocked uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks where blocker_id = p_blocker and blocked_id = p_blocked);
$$;

create or replace function public.blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks
                  where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

-- ---------------------------------------------------------------------------
-- Invitation links (only a hash of the token is stored)
-- ---------------------------------------------------------------------------
create table public.friend_invites (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  use_count int not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
create index friend_invites_creator_idx on public.friend_invites (creator_id, created_at desc);

create or replace function public.hash_invite_token(p_token text)
returns text language sql stable set search_path = '' as $$
  select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Friendships: one row per pair; a friendship only once accepted
-- ---------------------------------------------------------------------------
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  via_invite uuid references public.friend_invites (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> receiver_id),
  check ((status = 'pending') = (responded_at is null))
);
create unique index friendships_pair_key on public.friendships
  (least(requester_id, receiver_id), greatest(requester_id, receiver_id));
create index friendships_receiver_idx on public.friendships (receiver_id, status);
create index friendships_requester_idx on public.friendships (requester_id, status, created_at desc);
create trigger friendships_updated_at before update on public.friendships
  for each row execute function public.set_updated_at();

-- Every request sent, kept for a day, so cancelling and re-sending can't be used to
-- flood someone with notifications. Internal: no client access.
create table public.friend_request_log (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index friend_request_log_requester_idx on public.friend_request_log (requester_id, created_at desc);

create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships
                  where least(requester_id, receiver_id) = least(a, b)
                    and greatest(requester_id, receiver_id) = greatest(a, b)
                    and status = 'accepted');
$$;

-- Internal: someone's accepted friends (never callable from the API).
create or replace function public.friend_ids(p_user uuid)
returns table (friend_id uuid) language sql stable security definer set search_path = '' as $$
  select case when f.requester_id = p_user then f.receiver_id else f.requester_id end
    from public.friendships f
   where (f.requester_id = p_user or f.receiver_id = p_user) and f.status = 'accepted';
$$;

create or replace function public.mutual_friend_count(p_user uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.friend_ids(auth.uid()) a join public.friend_ids(p_user) b on b.friend_id = a.friend_id;
$$;

-- Pinned ("favourite") friends — personal.
create table public.friend_pins (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

-- Friends invited into a shared photo room (they join only if they accept).
create table public.room_invitations (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  invited_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_invitations_user_idx on public.room_invitations (user_id);
create index room_invitations_by_idx on public.room_invitations (invited_by, created_at desc);

-- What friends chose to share. Only written while the person's activity_visibility
-- is 'friends'; read through friend_activity_feed().
create table public.friend_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('strip_created', 'template_published', 'creation_shared', 'room_started')),
  entity_id uuid,
  count int not null default 1 check (count between 1 and 1000),
  created_at timestamptz not null default now()
);
create index friend_activity_user_idx on public.friend_activity (user_id, created_at desc);
create index friend_activity_entity_idx on public.friend_activity (entity_id) where entity_id is not null;

-- Creations someone chose to show on their profile.
alter table public.photo_projects add column on_profile boolean not null default false;
create index photo_projects_on_profile_idx on public.photo_projects (owner_id, updated_at desc) where on_profile;
create index photo_projects_on_profile_export_idx on public.photo_projects (export_path) where on_profile;
create index photo_projects_on_profile_thumb_idx on public.photo_projects (thumb_path) where on_profile;

create or replace function public.photo_projects_profile_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.on_profile then
    if new.export_path is null then
      raise exception 'Save the creation as an image before showing it on your profile';
    end if;
    -- only your own files can be shown (never a path into someone else's folder)
    if new.export_path not like new.owner_id::text || '/%'
       or (new.thumb_path is not null and new.thumb_path not like new.owner_id::text || '/%') then
      raise exception 'This creation can''t be shown on your profile';
    end if;
  end if;
  return new;
end $$;
create trigger photo_projects_profile_guard before insert or update of on_profile, export_path, thumb_path, owner_id on public.photo_projects
  for each row execute function public.photo_projects_profile_guard();

-- For "who is related to whom" lookups through messages of people who left a chat.
create index messages_conversation_sender_idx on public.messages (conversation_id, sender_id);

-- ---------------------------------------------------------------------------
-- Who can see whom
-- ---------------------------------------------------------------------------

-- You already have something with this person: a friendship or request (in any
-- state), a conversation, a room, a room invitation, or their messages in your chats.
create or replace function public.related_to(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from public.friendships f
             where least(f.requester_id, f.receiver_id) = least(auth.uid(), p_user)
               and greatest(f.requester_id, f.receiver_id) = greatest(auth.uid(), p_user))
    or exists (select 1 from public.conversation_members a
                 join public.conversation_members b on b.conversation_id = a.conversation_id
                where a.user_id = auth.uid() and b.user_id = p_user)
    or exists (select 1 from public.room_members a join public.room_members b on b.room_id = a.room_id
                where a.user_id = auth.uid() and b.user_id = p_user)
    or exists (select 1 from public.room_invitations i
                where (i.user_id = auth.uid() and i.invited_by = p_user) or (i.invited_by = auth.uid() and i.user_id = p_user))
    or exists (select 1 from public.conversation_members cm
                 join public.messages m on m.conversation_id = cm.conversation_id and m.sender_id = p_user
                where cm.user_id = auth.uid()));
$$;

-- Rows of public.profiles you may read (lists, names next to messages, ...).
create or replace function public.profile_listable(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    p_user = auth.uid()
    or public.is_admin()
    -- publishing a community template (public or by link) shows your name on it
    or exists (select 1 from public.community_templates c where c.creator_id = p_user and c.status = 'published')
    -- people you are in a chat or room with stay visible there, even after a block
    or public.shares_conversation_with(p_user)
    or exists (select 1 from public.room_members a join public.room_members b on b.room_id = a.room_id
                where a.user_id = auth.uid() and b.user_id = p_user)
    or (not public.has_blocked(p_user, auth.uid()) and (
          public.related_to(p_user)
          or exists (select 1 from public.user_privacy_settings s
                      where s.user_id = p_user and s.discoverability = 'everyone'))));
$$;

-- A profile page: anything listable, plus anyone who didn't hide from search
-- (you have to know their exact username or SNAPROOM ID to get there).
create or replace function public.can_view_profile(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.profile_listable(p_user)
      or (auth.uid() is not null and not public.has_blocked(p_user, auth.uid())
          and coalesce((select s.discoverability from public.user_privacy_settings s where s.user_id = p_user), 'username') = 'username');
$$;

drop policy "profiles readable by authenticated" on public.profiles;
-- logged-out visitors of a template shared by link also see who made it
drop policy "profiles readable by anon for published creators" on public.profiles;
create policy "profiles readable by anon for published creators" on public.profiles
  for select to anon using (exists (select 1 from public.community_templates c
    where c.creator_id = profiles.id and c.status = 'published'));
create policy "profiles visible to people who may see them" on public.profiles
  for select to authenticated using (public.profile_listable(id));

-- Online status, by the person's own setting.
create or replace function public.presence_visible(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    p_user = auth.uid()
    or (not public.blocked_between(auth.uid(), p_user)
        and case coalesce((select s.online_status_visibility from public.user_privacy_settings s where s.user_id = p_user), 'contacts')
              when 'contacts' then public.are_friends(auth.uid(), p_user) or public.shares_conversation_with(p_user)
              when 'friends' then public.are_friends(auth.uid(), p_user)
              else false end));
$$;

drop policy "presence visible to people you talk to" on public.user_presence;
create policy "presence visible by the person's setting" on public.user_presence
  for select to authenticated using (user_id = (select auth.uid()) or public.presence_visible(user_id));

-- The old switch now writes the new setting.
create or replace function public.set_presence_sharing(p_on boolean)
returns void language sql volatile security definer set search_path = '' as $$
  update public.user_privacy_settings
     set online_status_visibility = case when p_on then 'contacts' else 'nobody' end
   where user_id = auth.uid();
  insert into public.user_presence (user_id, share_presence) select auth.uid(), p_on where auth.uid() is not null
  on conflict (user_id) do update set share_presence = p_on;
$$;

-- Relationship from the caller's point of view.
create or replace function public.friend_state(p_user uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  f public.friendships;
begin
  if me is null then return 'anonymous'; end if;
  if p_user = me then return 'self'; end if;
  if public.has_blocked(me, p_user) then return 'blocked'; end if;
  if public.has_blocked(p_user, me) then return 'unavailable'; end if;
  select * into f from public.friendships
   where least(requester_id, receiver_id) = least(me, p_user) and greatest(requester_id, receiver_id) = greatest(me, p_user);
  if not found or f.status = 'declined' then return 'none'; end if;
  if f.status = 'accepted' then return 'friends'; end if;
  return case when f.requester_id = me then 'request_sent' else 'request_received' end;
end $$;

-- ---------------------------------------------------------------------------
-- Messaging permissions (replace the Message Booth's rules)
-- ---------------------------------------------------------------------------
create or replace function public.can_contact(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and auth.uid() is not null and p_user <> auth.uid()
     and exists (select 1 from public.profiles where id = p_user)
     and not public.blocked_between(auth.uid(), p_user)
     and case coalesce((select s.messaging_permission from public.user_privacy_settings s where s.user_id = p_user), 'friends')
           when 'everyone' then public.can_view_profile(p_user)
           when 'friends' then public.are_friends(auth.uid(), p_user)
           else false end;
$$;

create or replace function public.contact_refusal(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when public.blocked_between(auth.uid(), p_user) then 'You can''t message this person'
    when coalesce((select s.messaging_permission from public.user_privacy_settings s where s.user_id = p_user), 'friends') = 'nobody'
      then public.display_name_of(p_user) || ' isn''t accepting new conversations'
    when coalesce((select s.messaging_permission from public.user_privacy_settings s where s.user_id = p_user), 'friends') = 'friends'
      then public.display_name_of(p_user) || ' only accepts messages from friends. Send a friend request first.'
    else 'You can''t start a chat with this person' end;
$$;

-- Ongoing chats continue; starting (or restarting) one follows the other person's setting.
create or replace function public.start_direct(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  k text;
  conv uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_user is null or p_user = me then raise exception 'You can''t start a chat with yourself'; end if;
  if public.blocked_between(me, p_user) then raise exception 'You can''t message this person'; end if;
  k := least(me::text, p_user::text) || ':' || greatest(me::text, p_user::text);
  select id into conv from public.conversations where direct_key = k;
  if conv is not null and exists (select 1 from public.conversation_members
                                   where conversation_id = conv and user_id = p_user and status = 'active') then
    insert into public.conversation_members (conversation_id, user_id, role) values (conv, me, 'member')
    on conflict (conversation_id, user_id) do nothing;
    return conv;
  end if;
  if not public.can_contact(p_user) then raise exception '%', public.contact_refusal(p_user); end if;
  if conv is null then
    insert into public.conversations (kind, direct_key, created_by) values ('direct', k, me) returning id into conv;
    insert into public.conversation_members (conversation_id, user_id, role) values (conv, me, 'member'), (conv, p_user, 'member');
  else
    insert into public.conversation_members (conversation_id, user_id, role)
    select conv, u, 'member' from unnest(array[me, p_user]) u
    on conflict (conversation_id, user_id) do nothing;
  end if;
  return conv;
end $$;

-- Exact username lookup for the Message Booth, by the same rules as profile pages.
create or replace function public.find_person(p_username text)
returns table (id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path
    from public.profiles p
   where auth.uid() is not null
     and p.username = lower(btrim(ltrim(btrim(coalesce(p_username, '')), '@')))
     and p.id <> auth.uid()
     and not public.blocked_between(auth.uid(), p.id)
     and public.can_view_profile(p.id);
$$;

-- People you know: friends first, then co-members of your chats and rooms.
create or replace function public.my_contacts()
returns table (id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path
    from public.profiles p
   where p.id <> auth.uid()
     and not public.blocked_between(auth.uid(), p.id)
     and (p.id in (select friend_id from public.friend_ids(auth.uid()))
          or p.id in (select b.user_id from public.conversation_members a
                        join public.conversation_members b on b.conversation_id = a.conversation_id
                       where a.user_id = auth.uid() and a.status = 'active' and b.status = 'active')
          or p.id in (select b.user_id from public.room_members a
                        join public.room_members b on b.room_id = a.room_id
                       where a.user_id = auth.uid()))
   order by (p.id in (select friend_id from public.friend_ids(auth.uid()))) desc,
            coalesce(nullif(p.display_name, ''), p.username)
   limit 200;
$$;

-- No one-to-one messages or reactions between people who blocked each other.
create or replace function public.direct_blocked(p_conversation uuid, p_sender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
                   join public.conversation_members o on o.conversation_id = c.id and o.user_id <> p_sender
                  where c.id = p_conversation and c.kind = 'direct' and public.blocked_between(p_sender, o.user_id));
$$;

create or replace function public.messages_block_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'system' and public.direct_blocked(new.conversation_id, new.sender_id) then
    raise exception 'You can''t send messages in this chat';
  end if;
  return new;
end $$;
create trigger messages_block_guard before insert on public.messages
  for each row execute function public.messages_block_guard();

create or replace function public.reactions_block_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.direct_blocked(new.conversation_id, new.user_id) then
    raise exception 'You can''t react in this chat';
  end if;
  return new;
end $$;
create trigger reactions_block_guard before insert on public.message_reactions
  for each row execute function public.reactions_block_guard();

-- ---------------------------------------------------------------------------
-- Notifications: new kinds, a generic related entity, preferences
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'message', 'group_invite', 'photo_reply', 'letter', 'capsule', 'memory',
  'friend_request', 'friend_accepted', 'invite_join', 'room_invite'));
alter table public.notifications add column entity_id uuid;
create index notifications_entity_idx on public.notifications (entity_id) where entity_id is not null;

alter table public.notification_prefs
  add column friend_requests boolean not null default true,
  add column friend_accepted boolean not null default true,
  add column invite_joins boolean not null default true,
  add column room_invites boolean not null default true;

create or replace function public.wants_notification(p_user uuid, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select case p_kind
                            when 'message' then messages when 'group_invite' then group_invites
                            when 'photo_reply' then photo_replies when 'letter' then letters
                            when 'capsule' then capsules when 'memory' then memories
                            when 'friend_request' then friend_requests when 'friend_accepted' then friend_accepted
                            when 'invite_join' then invite_joins when 'room_invite' then room_invites end
                     from public.notification_prefs where user_id = p_user), true);
$$;

-- One notification per (person, kind, thing); delivered live on the person's private channel.
create or replace function public.notify_person(p_user uuid, p_kind text, p_actor uuid, p_entity uuid, p_preview text)
returns void language plpgsql security definer set search_path = '' as $$
declare n_id uuid;
begin
  if not public.wants_notification(p_user, p_kind) then return; end if;
  delete from public.notifications where user_id = p_user and kind = p_kind and entity_id = p_entity;
  insert into public.notifications (user_id, kind, actor_id, entity_id, preview)
  values (p_user, p_kind, p_actor, p_entity, left(coalesce(p_preview, ''), 140))
  returning id into n_id;
  delete from public.notifications where user_id = p_user and read_at < now() - interval '30 days';
  perform realtime.send(jsonb_build_object('notification_id', n_id), 'notification', 'user:' || p_user, true);
end $$;

-- The same rows under the names used in the product spec.
create view public.user_notifications with (security_invoker = true) as
  select n.id, n.user_id, n.kind as type, n.actor_id as related_user_id,
         coalesce(n.entity_id, n.message_id, n.conversation_id) as related_entity_id,
         n.read_at is not null as is_read, n.preview, n.created_at
    from public.notifications n
   where n.visible_at <= now();

-- ---------------------------------------------------------------------------
-- Friend requests
-- ---------------------------------------------------------------------------
create or replace function public.request_friend_internal(p_user uuid, p_invite uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  f public.friendships;
  existing boolean;
  fid uuid;
  recent int;
  nm text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'This person isn''t on SNAPROOM';
  end if;
  if p_user = me then raise exception 'You can''t send a friend request to yourself'; end if;
  if public.has_blocked(me, p_user) then raise exception 'You blocked this person. Unblock them first.'; end if;
  if public.has_blocked(p_user, me) or (p_invite is null and not public.can_view_profile(p_user)) then
    raise exception 'You can''t send a friend request to this person';
  end if;
  nm := public.display_name_of(p_user);
  select * into f from public.friendships
   where least(requester_id, receiver_id) = least(me, p_user) and greatest(requester_id, receiver_id) = greatest(me, p_user)
   for update;
  existing := found;
  if existing then
    if f.status = 'accepted' then raise exception 'You''re already friends with %', nm; end if;
    if f.status = 'pending' and f.requester_id = me then raise exception 'You already sent % a friend request', nm; end if;
    if f.status = 'pending' then raise exception '% already sent you a friend request. Accept it from your requests.', nm; end if;
    if f.requester_id = me and f.responded_at > now() - interval '7 days' then
      raise exception 'You can send % another request after %', nm, to_char(f.responded_at + interval '7 days', 'FMMonth FMDD');
    end if;
  end if;
  delete from public.friend_request_log where requester_id = me and created_at < now() - interval '1 day';
  select count(*) into recent from public.friend_request_log where requester_id = me and created_at > now() - interval '1 hour';
  if recent >= 30 then
    raise exception 'You''ve sent a lot of requests. Try again in a little while.' using errcode = 'P0429';
  end if;
  if (select count(*) from public.friend_request_log where requester_id = me and receiver_id = p_user) >= 3 then
    raise exception 'You''ve sent % several requests today. Try again tomorrow.', nm using errcode = 'P0429';
  end if;
  insert into public.friend_request_log (requester_id, receiver_id) values (me, p_user);
  if existing then
    update public.friendships
       set requester_id = me, receiver_id = p_user, status = 'pending', via_invite = p_invite,
           created_at = now(), responded_at = null
     where id = f.id
    returning id into fid;
  else
    begin
      insert into public.friendships (requester_id, receiver_id, via_invite) values (me, p_user, p_invite)
      returning id into fid;
    exception when unique_violation then
      raise exception 'There''s already a request between you and %', nm;
    end;
  end if;
  perform public.notify_person(p_user, case when p_invite is null then 'friend_request' else 'invite_join' end, me, fid,
    case when p_invite is null then 'wants to be your friend' else 'opened your invitation link and wants to be friends' end);
  return fid;
end $$;

create or replace function public.send_friend_request(p_user uuid)
returns uuid language sql volatile security definer set search_path = '' as $$
  select public.request_friend_internal(p_user, null);
$$;

-- Only the receiver answers, and only while the request is pending.
create or replace function public.respond_friend_request(p_request uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  f public.friendships;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into f from public.friendships where id = p_request for update;
  if not found or f.receiver_id <> me then raise exception 'This request isn''t yours to answer'; end if;
  if f.status <> 'pending' then raise exception 'This request was already answered'; end if;
  update public.friendships set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = f.id;
  update public.notifications set read_at = now()
   where user_id = me and entity_id = f.id and kind in ('friend_request', 'invite_join') and read_at is null;
  if p_accept then
    perform public.notify_person(f.requester_id, 'friend_accepted', me, f.id, 'accepted your friend request');
  end if;
end $$;

-- Only the sender cancels, and only while pending.
create or replace function public.cancel_friend_request(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.friendships;
begin
  select * into f from public.friendships where id = p_request for update;
  if not found or f.requester_id <> auth.uid() then raise exception 'This request isn''t yours to cancel'; end if;
  if f.status <> 'pending' then raise exception 'This request was already answered'; end if;
  delete from public.notifications where entity_id = f.id and kind in ('friend_request', 'invite_join');
  delete from public.friendships where id = f.id;
end $$;

-- Quietly ends a friendship (the other person isn't notified).
create or replace function public.remove_friend(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  delete from public.friendships
   where least(requester_id, receiver_id) = least(me, p_user) and greatest(requester_id, receiver_id) = greatest(me, p_user)
     and status = 'accepted';
  if not found then raise exception 'You aren''t friends with this person'; end if;
  delete from public.friend_pins where (user_id = me and friend_id = p_user) or (user_id = p_user and friend_id = me);
  delete from public.notifications
   where ((user_id = me and actor_id = p_user) or (user_id = p_user and actor_id = me)) and kind = 'friend_accepted';
end $$;

create or replace function public.block_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_user is null or p_user = me then raise exception 'You can''t block yourself'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'This person isn''t on SNAPROOM'; end if;
  if (select count(*) from public.user_blocks where blocker_id = me) >= 1000 then raise exception 'You''ve blocked too many people'; end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (me, p_user) on conflict (blocker_id, blocked_id) do nothing;
  delete from public.friendships
   where least(requester_id, receiver_id) = least(me, p_user) and greatest(requester_id, receiver_id) = greatest(me, p_user);
  delete from public.friend_pins where (user_id = me and friend_id = p_user) or (user_id = p_user and friend_id = me);
  delete from public.room_invitations where (user_id = me and invited_by = p_user) or (user_id = p_user and invited_by = me);
  delete from public.notifications
   where ((user_id = me and actor_id = p_user) or (user_id = p_user and actor_id = me))
     and kind in ('friend_request', 'friend_accepted', 'invite_join', 'room_invite');
  perform realtime.send(jsonb_build_object('blocked', true), 'friends', 'user:' || me, true);
end $$;

create or replace function public.unblock_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
  perform realtime.send(jsonb_build_object('blocked', false), 'friends', 'user:' || auth.uid(), true);
end $$;

-- Both people's devices refresh when anything between them changes.
create or replace function public.friendships_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.friendships;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  perform realtime.send(jsonb_build_object('friendship_id', r.id), 'friends', 'user:' || r.requester_id, true);
  perform realtime.send(jsonb_build_object('friendship_id', r.id), 'friends', 'user:' || r.receiver_id, true);
  if tg_op = 'UPDATE' and old.requester_id <> new.requester_id then
    perform realtime.send(jsonb_build_object('friendship_id', r.id), 'friends', 'user:' || old.requester_id, true);
  end if;
  return null;
end $$;
create trigger friendships_broadcast after insert or update or delete on public.friendships
  for each row execute function public.friendships_broadcast();

create or replace function public.friend_pins_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('pin', true), 'friends', 'user:' || coalesce(new.user_id, old.user_id), true);
  return null;
end $$;
create trigger friend_pins_broadcast after insert or delete on public.friend_pins
  for each row execute function public.friend_pins_broadcast();

-- ---------------------------------------------------------------------------
-- Invitation links
-- ---------------------------------------------------------------------------
create or replace function public.create_friend_invite(p_days int default 30)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  tok text;
  inv public.friend_invites;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_days is null or p_days not between 1 and 365 then raise exception 'Pick how long the link should work (1 to 365 days)'; end if;
  if (select count(*) from public.friend_invites i where i.creator_id = me and i.revoked_at is null and i.expires_at > now()) >= 5 then
    raise exception 'You can have up to 5 active invitation links. Turn one off first.';
  end if;
  if (select count(*) from public.friend_invites i where i.creator_id = me and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You''ve made a lot of links. Try again in a little while.' using errcode = 'P0429';
  end if;
  tok := public.random_token(24);
  insert into public.friend_invites (creator_id, token_hash, expires_at)
  values (me, public.hash_invite_token(tok), now() + make_interval(days => p_days))
  returning * into inv;
  return query select inv.id, tok, inv.expires_at;
end $$;

create or replace function public.revoke_friend_invite(p_invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.friend_invites set revoked_at = now()
   where id = p_invite and creator_id = auth.uid() and revoked_at is null;
  if not found then raise exception 'This link was already turned off'; end if;
end $$;

-- What an invitation link shows — to anyone, signed in or not. A link that was
-- turned off or has expired shows nothing about its creator.
create or replace function public.preview_friend_invite(p_token text)
returns table (status text, expires_at timestamptz, username text, display_name text, avatar_path text, bio text,
               snap_id text, joined_at timestamptz, relationship text, friendship_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  inv public.friend_invites;
  me uuid := auth.uid();
begin
  if char_length(coalesce(p_token, '')) not between 16 and 64 then return; end if;
  select * into inv from public.friend_invites i where i.token_hash = public.hash_invite_token(p_token);
  if not found then return; end if;
  if inv.revoked_at is not null then
    return query select 'revoked'::text, null::timestamptz, null::text, null::text, null::text, null::text, null::text, null::timestamptz, null::text, null::uuid;
    return;
  end if;
  if inv.expires_at <= now() then
    return query select 'expired'::text, null::timestamptz, null::text, null::text, null::text, null::text, null::text, null::timestamptz, null::text, null::uuid;
    return;
  end if;
  if me is not null and public.has_blocked(inv.creator_id, me) then
    return query select 'unavailable'::text, null::timestamptz, null::text, null::text, null::text, null::text, null::text, null::timestamptz, null::text, null::uuid;
    return;
  end if;
  return query
    select 'ok'::text, inv.expires_at, p.username, p.display_name, p.avatar_path, p.bio, p.snap_id, p.created_at,
           public.friend_state(inv.creator_id),
           (select f.id from public.friendships f
             where me is not null
               and least(f.requester_id, f.receiver_id) = least(me, inv.creator_id)
               and greatest(f.requester_id, f.receiver_id) = greatest(me, inv.creator_id))
      from public.profiles p where p.id = inv.creator_id;
end $$;

-- Using a link sends a request to its creator; they still have to accept it.
create or replace function public.request_friend_via_invite(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.friend_invites;
  fid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into inv from public.friend_invites where token_hash = public.hash_invite_token(p_token) for update;
  if not found or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'This invitation link has expired or was turned off';
  end if;
  if inv.creator_id = auth.uid() then raise exception 'This is your own invitation link'; end if;
  fid := public.request_friend_internal(inv.creator_id, inv.id);
  update public.friend_invites set use_count = use_count + 1, last_used_at = now() where id = inv.id;
  return fid;
end $$;

-- ---------------------------------------------------------------------------
-- Reading: search, profiles, lists, suggestions, activity
-- ---------------------------------------------------------------------------
create or replace function public.search_people(p_query text)
returns table (id uuid, username text, display_name text, avatar_path text, bio text, snap_id text,
               mutual_count int, state text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  q text := left(btrim(coalesce(p_query, '')), 60);
  handle text;
  code text;
  pattern text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if char_length(q) < 2 then return; end if;
  handle := lower(ltrim(q, '@'));
  code := upper(regexp_replace(q, '[^a-zA-Z0-9]', '', 'g'));
  pattern := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
  with candidates as (
    select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.snap_id,
           coalesce(s.discoverability, 'username') as disc,
           (p.username = handle or p.snap_id = code) as exact
      from public.profiles p
      left join public.user_privacy_settings s on s.user_id = p.id
     where p.id <> me
       and (p.username = handle or p.snap_id = code
            or (char_length(q) >= 3 and (p.display_name ilike '%' || pattern || '%'
                                          or p.username like lower(ltrim(pattern, '@')) || '%')))
     order by (p.username = handle or p.snap_id = code) desc
     limit 400
  ), visible as (
    select c.* from candidates c
     where not public.blocked_between(me, c.id)
       and (c.disc = 'everyone' or (c.exact and c.disc = 'username') or public.related_to(c.id))
  )
  select v.id, v.username, v.display_name, v.avatar_path, v.bio, v.snap_id,
         public.mutual_friend_count(v.id), public.friend_state(v.id)
    from visible v
   order by v.exact desc, public.mutual_friend_count(v.id) desc, coalesce(nullif(v.display_name, ''), v.username)
   limit 20;
end $$;

create or replace function public.get_profile(p_handle text)
returns table (id uuid, username text, display_name text, avatar_path text, bio text, snap_id text, joined_at timestamptz,
               state text, friendship_id uuid, friends_since timestamptz, mutual_count int, last_seen timestamptz,
               can_message boolean, direct_id uuid, pinned boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  h text := btrim(coalesce(p_handle, ''));
  target public.profiles;
  f public.friendships;
  conv uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into target from public.profiles p
   where p.username = lower(ltrim(h, '@')) or p.snap_id = upper(regexp_replace(h, '[^a-zA-Z0-9]', '', 'g'))
   order by (p.username = lower(ltrim(h, '@'))) desc
   limit 1;
  if not found or public.has_blocked(target.id, me) or not public.can_view_profile(target.id) then return; end if;
  select * into f from public.friendships x
   where least(x.requester_id, x.receiver_id) = least(me, target.id) and greatest(x.requester_id, x.receiver_id) = greatest(me, target.id);
  select c.id into conv from public.conversations c
   where c.direct_key = least(me::text, target.id::text) || ':' || greatest(me::text, target.id::text)
     and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = target.id and m.status = 'active')
     and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = me and m.status = 'active');
  return query select
    target.id, target.username, target.display_name, target.avatar_path, target.bio, target.snap_id, target.created_at,
    public.friend_state(target.id),
    case when f.status in ('pending', 'accepted') then f.id end,
    case when f.status = 'accepted' then f.responded_at end,
    case when target.id = me then 0 else public.mutual_friend_count(target.id) end,
    (select up.last_seen_at from public.user_presence up where up.user_id = target.id and public.presence_visible(target.id)),
    target.id <> me and not public.blocked_between(me, target.id) and (conv is not null or public.can_contact(target.id)),
    conv,
    exists (select 1 from public.friend_pins fp where fp.user_id = me and fp.friend_id = target.id);
end $$;

-- Creations someone shows on their profile (only to people who may see the profile).
create or replace function public.profile_creations(p_user uuid)
returns table (id uuid, title text, kind text, export_path text, thumb_path text, photo_count int, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select pr.id, pr.title, pr.kind, pr.export_path, pr.thumb_path, pr.photo_count, pr.updated_at
    from public.photo_projects pr
   where pr.owner_id = p_user and pr.on_profile and pr.export_path is not null and public.can_view_profile(p_user)
   order by pr.updated_at desc
   limit 60;
$$;

-- Others may read the image files of creations shown on a profile they can see
-- (only files in the owner's own folder).
create or replace function public.profile_file_visible(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.photo_projects pr
                  where pr.on_profile and (pr.export_path = p_name or pr.thumb_path = p_name)
                    and split_part(p_name, '/', 1) = pr.owner_id::text
                    and public.can_view_profile(pr.owner_id));
$$;
create policy "profile creations readable" on storage.objects for select to authenticated
  using (bucket_id = 'exports' and public.profile_file_visible(name));

create or replace function public.my_friends()
returns table (id uuid, username text, display_name text, avatar_path text, bio text, snap_id text,
               friendship_id uuid, friends_since timestamptz, pinned boolean, last_seen timestamptz, direct_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.snap_id, f.id, f.responded_at,
         exists (select 1 from public.friend_pins fp where fp.user_id = auth.uid() and fp.friend_id = p.id),
         (select up.last_seen_at from public.user_presence up where up.user_id = p.id and public.presence_visible(p.id)),
         (select c.id from public.conversations c
           where c.direct_key = least(auth.uid()::text, p.id::text) || ':' || greatest(auth.uid()::text, p.id::text)
             and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid() and m.status = 'active'))
    from public.friendships f
    join public.profiles p on p.id = case when f.requester_id = auth.uid() then f.receiver_id else f.requester_id end
   where (f.requester_id = auth.uid() or f.receiver_id = auth.uid()) and f.status = 'accepted'
   order by 9 desc, coalesce(nullif(p.display_name, ''), p.username);
$$;

create or replace function public.friend_requests()
returns table (id uuid, direction text, created_at timestamptz, via_invite boolean, user_id uuid, username text,
               display_name text, avatar_path text, bio text, snap_id text, mutual_count int)
language sql stable security definer set search_path = '' as $$
  select f.id, case when f.receiver_id = auth.uid() then 'received' else 'sent' end, f.created_at, f.via_invite is not null,
         p.id, p.username, p.display_name, p.avatar_path, p.bio, p.snap_id, public.mutual_friend_count(p.id)
    from public.friendships f
    join public.profiles p on p.id = case when f.requester_id = auth.uid() then f.receiver_id else f.requester_id end
   where (f.requester_id = auth.uid() or f.receiver_id = auth.uid()) and f.status = 'pending'
   order by f.created_at desc;
$$;

-- Friends of friends who appear in search, and people you already share a chat or
-- room with — never anyone you already have a friendship, request or block with.
create or replace function public.friend_suggestions()
returns table (id uuid, username text, display_name text, avatar_path text, bio text, snap_id text,
               mutual_count int, reason text)
language sql stable security definer set search_path = '' as $$
  with mine as (select friend_id from public.friend_ids(auth.uid())),
  fof as (
    select x.friend_id as uid, count(*)::int as mutual
      from mine m cross join lateral public.friend_ids(m.friend_id) x
     group by x.friend_id
  ),
  contacts as (
    select b.user_id as uid from public.conversation_members a
      join public.conversation_members b on b.conversation_id = a.conversation_id
     where a.user_id = auth.uid() and a.status = 'active' and b.status = 'active'
    union
    select b.user_id from public.room_members a join public.room_members b on b.room_id = a.room_id
     where a.user_id = auth.uid()
  ),
  candidates as (
    select f.uid, f.mutual, 'mutual'::text as reason from fof f
      join public.user_privacy_settings s on s.user_id = f.uid and s.discoverability = 'everyone'
    union all
    select c.uid, coalesce((select f.mutual from fof f where f.uid = c.uid), 0), 'contact' from contacts c
  ),
  best as (
    select distinct on (c.uid) c.uid, c.mutual, c.reason from candidates c
     where c.uid <> auth.uid()
       and not exists (select 1 from public.friendships x
                        where least(x.requester_id, x.receiver_id) = least(auth.uid(), c.uid)
                          and greatest(x.requester_id, x.receiver_id) = greatest(auth.uid(), c.uid))
       and not public.blocked_between(auth.uid(), c.uid)
     order by c.uid, c.mutual desc, (c.reason = 'contact') desc
  )
  select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.snap_id, b.mutual, b.reason
    from best b join public.profiles p on p.id = b.uid
   order by b.mutual desc, (b.reason = 'contact') desc, coalesce(nullif(p.display_name, ''), p.username)
   limit 12;
$$;

create or replace function public.my_blocked()
returns table (id uuid, username text, display_name text, avatar_path text, blocked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, b.created_at
    from public.user_blocks b join public.profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc;
$$;

-- Activity log (written only while the person shares activity with friends).
create or replace function public.log_activity(p_user uuid, p_kind text, p_entity uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select activity_visibility from public.user_privacy_settings where user_id = p_user), 'nobody') <> 'friends' then
    return;
  end if;
  if p_kind = 'strip_created' then
    update public.friend_activity set count = least(count + 1, 1000), created_at = now()
     where user_id = p_user and kind = 'strip_created' and created_at > now() - interval '6 hours';
    if found then return; end if;
  end if;
  insert into public.friend_activity (user_id, kind, entity_id) values (p_user, p_kind, p_entity);
  delete from public.friend_activity where user_id = p_user and created_at < now() - interval '90 days';
end $$;

create or replace function public.activity_on_project()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'strip' then perform public.log_activity(new.owner_id, 'strip_created', new.id); end if;
    if new.on_profile then perform public.log_activity(new.owner_id, 'creation_shared', new.id); end if;
  elsif new.on_profile and not old.on_profile then
    perform public.log_activity(new.owner_id, 'creation_shared', new.id);
  elsif old.on_profile and not new.on_profile then
    delete from public.friend_activity where entity_id = new.id and kind = 'creation_shared';
  end if;
  return null;
end $$;
create trigger photo_projects_activity after insert or update of on_profile on public.photo_projects
  for each row execute function public.activity_on_project();

create or replace function public.activity_on_template()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' and new.visibility = 'public' then
    perform public.log_activity(new.creator_id, 'template_published', new.id);
  end if;
  return null;
end $$;
create trigger community_templates_activity after insert on public.community_templates
  for each row execute function public.activity_on_template();

create or replace function public.activity_on_room()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.log_activity(new.owner_id, 'room_started', new.id);
  return null;
end $$;
create trigger rooms_activity after insert on public.rooms
  for each row execute function public.activity_on_room();

create or replace function public.friend_activity_feed()
returns table (id uuid, user_id uuid, username text, display_name text, avatar_path text, kind text, entity_id uuid,
               count int, created_at timestamptz, title text, image_bucket text, image_path text)
language sql stable security definer set search_path = '' as $$
  select a.id, p.id, p.username, p.display_name, p.avatar_path, a.kind, a.entity_id, a.count, a.created_at,
         case a.kind when 'template_published' then t.name when 'creation_shared' then pr.title else '' end,
         case a.kind when 'template_published' then 'templates' when 'creation_shared' then 'exports' end,
         case a.kind when 'template_published' then t.preview_path when 'creation_shared' then coalesce(pr.thumb_path, pr.export_path) end
    from public.friend_activity a
    join public.profiles p on p.id = a.user_id
    join public.user_privacy_settings s on s.user_id = a.user_id and s.activity_visibility = 'friends'
    left join public.community_templates t on a.kind = 'template_published' and t.id = a.entity_id
    left join public.photo_projects pr on a.kind = 'creation_shared' and pr.id = a.entity_id
   where a.user_id in (select friend_id from public.friend_ids(auth.uid()))
     and a.created_at > now() - interval '90 days'
     and (a.kind <> 'template_published' or (t.status = 'published' and t.visibility = 'public'))
     and (a.kind <> 'creation_shared' or pr.on_profile)
   order by a.created_at desc
   limit 60;
$$;

-- ---------------------------------------------------------------------------
-- Inviting friends into a shared photo room
-- ---------------------------------------------------------------------------
create or replace function public.invite_friends_to_room(p_room uuid, p_users uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.rooms;
  u uuid;
  n int := 0;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.is_room_member(p_room) then raise exception 'You aren''t in this room'; end if;
  select * into r from public.rooms where id = p_room;
  if r.is_locked then raise exception 'This room is locked. Unlock it to invite people.'; end if;
  if coalesce(array_length(p_users, 1), 0) = 0 then return 0; end if;
  if array_length(p_users, 1) > 20 then raise exception 'Invite up to 20 friends at a time'; end if;
  if (select count(*) from public.room_invitations where invited_by = me and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'You''ve sent a lot of invitations. Try again in a little while.' using errcode = 'P0429';
  end if;
  foreach u in array p_users loop
    if not public.are_friends(me, u) then raise exception 'You can only invite your friends'; end if;
    continue when exists (select 1 from public.room_members where room_id = p_room and user_id = u);
    insert into public.room_invitations (room_id, user_id, invited_by) values (p_room, u, me)
    on conflict (room_id, user_id) do update set invited_by = excluded.invited_by, created_at = now();
    perform public.notify_person(u, 'room_invite', me, p_room, 'invited you to the shared booth “' || r.name || '”');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.respond_room_invitation(p_room uuid, p_accept boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.rooms;
begin
  delete from public.room_invitations where room_id = p_room and user_id = me;
  if not found then raise exception 'This invitation is no longer available'; end if;
  update public.notifications set read_at = now()
   where user_id = me and kind = 'room_invite' and entity_id = p_room and read_at is null;
  if not p_accept then return null; end if;
  select * into r from public.rooms where id = p_room;
  if not found then raise exception 'This room no longer exists'; end if;
  if exists (select 1 from public.room_members where room_id = p_room and user_id = me) then return p_room; end if;
  if r.is_locked then raise exception 'This room is locked by its owner'; end if;
  if (select count(*) from public.room_members where room_id = p_room) >= r.max_members then raise exception 'This room is full'; end if;
  insert into public.room_members (room_id, user_id, role) values (p_room, me, 'member');
  return p_room;
end $$;

create or replace function public.my_room_invitations()
returns table (room_id uuid, room_name text, invited_by uuid, inviter_name text, inviter_avatar text,
               member_count int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, i.invited_by, public.display_name_of(i.invited_by), p.avatar_path,
         (select count(*)::int from public.room_members m where m.room_id = r.id), i.created_at
    from public.room_invitations i
    join public.rooms r on r.id = i.room_id
    join public.profiles p on p.id = i.invited_by
   where i.user_id = auth.uid()
   order by i.created_at desc;
$$;

-- The inbox shows a friend's last-seen time by their online-status setting.
create or replace function public.my_conversations()
returns table (
  id uuid, kind text, title text, avatar_path text, created_at timestamptz,
  my_role text, my_status text, muted boolean, member_count int, invited_by_name text,
  other_id uuid, other_name text, other_username text, other_avatar text, other_last_seen timestamptz,
  last_id uuid, last_kind text, last_body text, last_sender uuid, last_deleted boolean, last_at timestamptz,
  unread_count int, daily_question boolean,
  streak_enabled boolean, streak_count int, streak_longest int, streak_last_day date)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.title, c.avatar_path, c.created_at,
         me.role, me.status, me.muted,
         (select count(*)::int from public.conversation_members x where x.conversation_id = c.id and x.status = 'active'),
         case when me.status = 'invited' then public.display_name_of(me.invited_by) end,
         o.id, coalesce(nullif(o.display_name, ''), o.username), o.username, o.avatar_path,
         (select up.last_seen_at from public.user_presence up where up.user_id = o.id and public.presence_visible(o.id)),
         lm.id, lm.kind, case when lm.kind in ('text', 'photo', 'voice', 'polaroid', 'strip') then left(lm.body, 140) else '' end,
         lm.sender_id, lm.deleted_at is not null, lm.created_at,
         case when me.status = 'active' then
           (select count(*)::int from (select 1 from public.messages m
             where m.conversation_id = c.id and m.sender_id <> me.user_id and m.deleted_at is null and m.kind <> 'system'
               and m.created_at > greatest(coalesce(r.last_read_at, '-infinity'::timestamptz), me.joined_at,
                                           coalesce(me.cleared_at, '-infinity'::timestamptz))
             limit 100) u)
         else 0 end,
         c.daily_question,
         coalesce(s.enabled, false), coalesce(s.current_count, 0), coalesce(s.longest_count, 0), s.last_complete_day
    from public.conversation_members me
    join public.conversations c on c.id = me.conversation_id
    left join public.message_receipts r on r.conversation_id = c.id and r.user_id = me.user_id
    left join public.photo_streaks s on s.conversation_id = c.id
    left join lateral (
      select p.* from public.conversation_members om join public.profiles p on p.id = om.user_id
       where c.kind = 'direct' and om.conversation_id = c.id and om.user_id <> me.user_id limit 1) o on true
    left join lateral (
      select m.* from public.messages m
       where me.status = 'active' and m.conversation_id = c.id
         and m.created_at >= greatest(me.joined_at, coalesce(me.cleared_at, '-infinity'::timestamptz))
       order by m.created_at desc limit 1) lm on true
   where me.user_id = auth.uid()
   order by coalesce(lm.created_at, c.created_at) desc;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.user_privacy_settings enable row level security;
alter table public.user_blocks enable row level security;
alter table public.friend_invites enable row level security;
alter table public.friendships enable row level security;
alter table public.friend_pins enable row level security;
alter table public.room_invitations enable row level security;
alter table public.friend_activity enable row level security;
alter table public.friend_request_log enable row level security;

create policy "own privacy settings" on public.user_privacy_settings
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- you see the people you blocked; nobody learns who blocked them
create policy "own blocks" on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
create policy "own invitation links" on public.friend_invites
  for select to authenticated using (creator_id = (select auth.uid()));
create policy "friendships you are part of" on public.friendships
  for select to authenticated using (requester_id = (select auth.uid()) or receiver_id = (select auth.uid()));
create policy "own pins" on public.friend_pins
  for select to authenticated using (user_id = (select auth.uid()));
create policy "pin your friends" on public.friend_pins
  for insert to authenticated with check (user_id = (select auth.uid()) and public.are_friends((select auth.uid()), friend_id));
create policy "unpin" on public.friend_pins
  for delete to authenticated using (user_id = (select auth.uid()));
create policy "room invitations you sent or received" on public.room_invitations
  for select to authenticated using (user_id = (select auth.uid()) or invited_by = (select auth.uid()));
create policy "own activity" on public.friend_activity
  for select to authenticated using (user_id = (select auth.uid()));

-- Table privileges: nothing for anonymous visitors; writes only through the functions
-- above, except your own settings and pins.
revoke all on public.user_privacy_settings, public.user_blocks, public.friend_invites, public.friendships,
  public.friend_pins, public.room_invitations, public.friend_activity, public.user_notifications, public.friend_request_log from anon;
revoke all on public.friend_request_log from authenticated;
revoke insert, update, delete, truncate, references, trigger on public.user_blocks, public.friend_invites,
  public.friendships, public.room_invitations, public.friend_activity from authenticated;
revoke all on public.user_privacy_settings, public.friend_pins from authenticated;
grant select, insert on public.user_privacy_settings to authenticated;
grant update (discoverability, messaging_permission, activity_visibility, online_status_visibility)
  on public.user_privacy_settings to authenticated;
grant select, insert, delete on public.friend_pins to authenticated;
revoke select on public.friend_invites from authenticated;
grant select (id, creator_id, expires_at, revoked_at, use_count, last_used_at, created_at) on public.friend_invites to authenticated;
revoke all on public.user_notifications from authenticated;
grant select on public.user_notifications to authenticated;

-- Internal helpers are not callable from the API.
revoke execute on function public.friend_ids(uuid), public.mutual_friend_count(uuid), public.notify_person(uuid, text, uuid, uuid, text),
  public.request_friend_internal(uuid, uuid), public.log_activity(uuid, text, uuid), public.contact_refusal(uuid),
  public.direct_blocked(uuid, uuid), public.new_snap_id(), public.hash_invite_token(text), public.has_blocked(uuid, uuid),
  public.blocked_between(uuid, uuid), public.related_to(uuid),
  public.profiles_before_write(), public.profiles_after_insert(), public.photo_projects_profile_guard(),
  public.messages_block_guard(), public.reactions_block_guard(), public.friendships_broadcast(),
  public.friend_pins_broadcast(), public.activity_on_project(), public.activity_on_template(), public.activity_on_room()
  from public, anon, authenticated;

revoke execute on function public.send_friend_request(uuid), public.respond_friend_request(uuid, boolean),
  public.cancel_friend_request(uuid), public.remove_friend(uuid), public.block_user(uuid), public.unblock_user(uuid),
  public.create_friend_invite(int), public.revoke_friend_invite(uuid), public.request_friend_via_invite(text),
  public.search_people(text), public.get_profile(text), public.profile_creations(uuid), public.my_friends(),
  public.friend_requests(), public.friend_suggestions(), public.my_blocked(), public.friend_activity_feed(),
  public.invite_friends_to_room(uuid, uuid[]), public.respond_room_invitation(uuid, boolean), public.my_room_invitations(),
  public.friend_state(uuid), public.are_friends(uuid, uuid), public.profile_listable(uuid), public.can_view_profile(uuid),
  public.presence_visible(uuid), public.preview_friend_invite(text), public.profile_file_visible(text)
  from public, anon;
grant execute on function public.send_friend_request(uuid), public.respond_friend_request(uuid, boolean),
  public.cancel_friend_request(uuid), public.remove_friend(uuid), public.block_user(uuid), public.unblock_user(uuid),
  public.create_friend_invite(int), public.revoke_friend_invite(uuid), public.request_friend_via_invite(text),
  public.search_people(text), public.get_profile(text), public.profile_creations(uuid), public.my_friends(),
  public.friend_requests(), public.friend_suggestions(), public.my_blocked(), public.friend_activity_feed(),
  public.invite_friends_to_room(uuid, uuid[]), public.respond_room_invitation(uuid, boolean), public.my_room_invitations(),
  public.friend_state(uuid), public.are_friends(uuid, uuid), public.profile_listable(uuid), public.can_view_profile(uuid),
  public.presence_visible(uuid), public.preview_friend_invite(text), public.profile_file_visible(text)
  to authenticated;
-- the invitation page works before signing in
grant execute on function public.preview_friend_invite(text) to anon;
