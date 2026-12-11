-- =============================================================================
-- SNAPROOM — The Message Booth
--
-- Private conversations (one-to-one and groups) with Polaroid messages, letters,
-- time capsules, a shared memory wall, an optional daily question and optional
-- photo streaks.
--
-- Security model
--  * Every table has Row Level Security. Active membership of a conversation is
--    the only way to see anything inside it.
--  * Members see messages from the moment they joined (or cleared their history).
--  * Writes that create several rows that must agree (a message and its files, a
--    letter, a capsule, membership changes) go through SECURITY DEFINER functions
--    that take the caller from auth.uid(). Clients never choose sender ids,
--    timestamps, or the conversation of a companion row.
--  * Time capsules are sealed by the database clock: their content rows and files
--    are invisible to everyone except the sender until unlock_at <= now().
--  * Media lives in the private `message-media` bucket under
--    <conversation_id>/<uploader_id>/<file>. A file is readable only by its
--    uploader, or by a member while a row they may see references it.
-- =============================================================================

create or replace function public.try_uuid(p text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

create or replace function public.try_int(p text)
returns int language plpgsql immutable set search_path = '' as $$
begin
  return p::int;
exception when others then
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Conversations and membership
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'group')),
  title text check (title is null or char_length(btrim(title)) between 1 and 60),
  avatar_path text check (avatar_path is null or char_length(avatar_path) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  direct_key text unique,
  invite_code text unique,
  daily_question boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_shape check (
    (kind = 'direct' and direct_key is not null and title is null and invite_code is null)
    or (kind = 'group' and direct_key is null and title is not null))
);
create trigger conversations_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();
create trigger conversations_rate before insert on public.conversations
  for each row execute function public.enforce_rate_limit('created_by', '30', '1 hour');

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  -- 'invited' members of a group see the invitation only, never the conversation
  status text not null default 'active' check (status in ('active', 'invited')),
  invited_by uuid references public.profiles (id) on delete set null,
  joined_at timestamptz not null default now(),
  cleared_at timestamptz,
  muted boolean not null default false,
  last_photo_day date,
  primary key (conversation_id, user_id)
);
create index conversation_members_user_idx on public.conversation_members (user_id, status);

create or replace function public.is_conversation_member(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members
                  where conversation_id = p_conversation and user_id = auth.uid() and status = 'active');
$$;

create or replace function public.is_conversation_invitee(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members
                  where conversation_id = p_conversation and user_id = auth.uid() and status = 'invited');
$$;

create or replace function public.conversation_role(p_conversation uuid)
returns text language sql stable security definer set search_path = '' as $$
  select role from public.conversation_members
   where conversation_id = p_conversation and user_id = auth.uid() and status = 'active';
$$;

-- The earliest message time the caller may see ('infinity' when not a member).
create or replace function public.member_since(p_conversation uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select coalesce((select greatest(joined_at, coalesce(cleared_at, '-infinity'::timestamptz))
                     from public.conversation_members
                    where conversation_id = p_conversation and user_id = auth.uid() and status = 'active'),
                  'infinity'::timestamptz);
$$;

create or replace function public.shares_conversation_with(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members a
                   join public.conversation_members b on b.conversation_id = a.conversation_id
                  where a.user_id = auth.uid() and b.user_id = p_user
                    and a.status = 'active' and b.status = 'active');
$$;

-- ---------------------------------------------------------------------------
-- Messages and their parts
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('text', 'photo', 'voice', 'polaroid', 'letter', 'capsule', 'strip', 'system')),
  body text not null default '' check (char_length(body) <= 4000),
  reply_to uuid references public.messages (id) on delete set null,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) < 16384),
  client_id text check (client_id is null or char_length(client_id) <= 64),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  unique (sender_id, client_id)
);
create index messages_conversation_created_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_created_idx on public.messages (sender_id, created_at desc);
create index messages_reply_idx on public.messages (reply_to);
create trigger messages_rate before insert on public.messages
  for each row execute function public.enforce_rate_limit('sender_id', '600', '1 hour');

create table public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  uploader_id uuid not null references public.profiles (id) on delete cascade,
  path text not null unique check (char_length(path) <= 300),
  kind text not null check (kind in ('image', 'audio')),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp',
                                     'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  width int check (width between 1 and 10000),
  height int check (height between 1 and 10000),
  duration_ms int check (duration_ms between 0 and 120000),
  slot int check (slot between 0 and 7),
  created_at timestamptz not null default now()
);
create index message_attachments_message_idx on public.message_attachments (message_id);
create unique index message_attachments_slot_idx on public.message_attachments (message_id, slot) where slot is not null;

create table public.time_capsules (
  message_id uuid primary key references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  unlock_at timestamptz not null,
  design text not null check (design in ('tin', 'wax', 'bottle', 'gift')),
  body text not null default '' check (char_length(body) <= 5000),
  created_at timestamptz not null default now()
);

-- Content of a message (attachments, letter, capsule) is visible when the message is,
-- except a capsule that is still sealed for anyone but its sender.
create or replace function public.message_content_visible(p_message uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.messages m
      join public.conversation_members cm
        on cm.conversation_id = m.conversation_id and cm.user_id = auth.uid() and cm.status = 'active'
     where m.id = p_message
       and m.created_at >= greatest(cm.joined_at, coalesce(cm.cleared_at, '-infinity'::timestamptz))
       and not exists (select 1 from public.time_capsules t
                        where t.message_id = m.id and t.sender_id <> auth.uid() and t.unlock_at > now()));
$$;

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reaction text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, reaction)
);
create index message_reactions_user_idx on public.message_reactions (user_id, created_at desc);
create trigger message_reactions_rate before insert on public.message_reactions
  for each row execute function public.enforce_rate_limit('user_id', '600', '1 hour');

-- Reactions are original SNAPROOM stickers (see src/lib/reactions.ts) or a custom
-- postage stamp with up to 10 capital letters, digits, spaces, ! or ?.
create or replace function public.valid_reaction(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p ~ '^stamp:[A-Z0-9!? ]{1,10}$' and btrim(substring(p from 7)) <> ''
      or p = any (array[
        'heart', 'heart-pink', 'heart-face', 'heart-trio',
        'star', 'sparkle', 'shooting-star', 'star-face',
        'daisy', 'tulip', 'sunflower', 'flower-pink',
        'bear', 'cat', 'bunny', 'ghost',
        'film-roll', 'camera', 'polaroid', 'flash-bulb',
        'doodle-haha', 'doodle-wow', 'doodle-yes', 'doodle-aww', 'xoxo', 'smiley']);
$$;

create or replace function public.before_reaction_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.valid_reaction(new.reaction) then raise exception 'Unknown reaction'; end if;
  select conversation_id into new.conversation_id from public.messages
   where id = new.message_id and deleted_at is null and kind <> 'system';
  if new.conversation_id is null then raise exception 'Message not found'; end if;
  if (select count(*) from public.message_reactions
       where message_id = new.message_id and user_id = new.user_id) >= 6 then
    raise exception 'That is plenty of reactions for one message';
  end if;
  return new;
end $$;
create trigger message_reactions_before_insert before insert on public.message_reactions
  for each row execute function public.before_reaction_insert();

-- Read cursor per member: feeds read receipts ("Seen") and unread counts.
create table public.message_receipts (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Personal favourites ("save this message").
create table public.saved_messages (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create or replace function public.before_saved_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select conversation_id into new.conversation_id from public.messages where id = new.message_id;
  if new.conversation_id is null then raise exception 'Message not found'; end if;
  return new;
end $$;
create trigger saved_messages_before_insert before insert on public.saved_messages
  for each row execute function public.before_saved_insert();

-- ---------------------------------------------------------------------------
-- Letters
-- ---------------------------------------------------------------------------
create table public.digital_letters (
  message_id uuid primary key references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  envelope text not null check (envelope in ('kraft', 'airmail', 'blush', 'midnight', 'meadow')),
  paper text not null check (paper in ('cream', 'lined', 'grid', 'parchment', 'floral')),
  font text not null check (font in ('Caveat', 'Homemade Apple', 'Dancing Script', 'Pacifico', 'Permanent Marker', 'Fraunces')),
  ink text not null default '#1c1a17' check (ink ~ '^#[0-9a-fA-F]{6}$'),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  stickers jsonb not null default '[]'::jsonb check (jsonb_typeof(stickers) = 'array' and jsonb_array_length(stickers) <= 12),
  signature jsonb check (signature is null or (jsonb_typeof(signature) = 'object' and pg_column_size(signature) < 24000)),
  created_at timestamptz not null default now()
);

create table public.letter_opens (
  message_id uuid not null references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  opened_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Memory wall
-- ---------------------------------------------------------------------------
create table public.memory_albums (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index memory_albums_conversation_idx on public.memory_albums (conversation_id);

create table public.memory_wall_items (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  added_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  source text not null default 'upload' check (source in ('message', 'upload')),
  message_id uuid references public.messages (id) on delete cascade,
  attachment_id uuid unique references public.message_attachments (id) on delete cascade,
  path text not null check (char_length(path) <= 300),
  width int, height int,
  caption text not null default '' check (char_length(caption) <= 200),
  album_id uuid references public.memory_albums (id) on delete set null,
  pinned boolean not null default false,
  memory_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_wall_conversation_idx on public.memory_wall_items (conversation_id, memory_date desc);
create index memory_wall_path_idx on public.memory_wall_items (path);
create trigger memory_wall_updated_at before update on public.memory_wall_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Daily question (optional, per conversation)
-- ---------------------------------------------------------------------------
create table public.daily_questions (
  id int primary key,
  prompt text not null check (char_length(prompt) between 5 and 140)
);
insert into public.daily_questions (id, prompt) values
  (1, 'What made you happy today?'),
  (2, 'What''s your favourite memory of us?'),
  (3, 'Where would you travel tomorrow?'),
  (4, 'Share something beautiful you saw today.'),
  (5, 'What song is stuck in your head?'),
  (6, 'What did you eat today that was worth a photo?'),
  (7, 'What''s the view from where you are right now?'),
  (8, 'What made you laugh today?'),
  (9, 'What are you looking forward to this week?'),
  (10, 'Show us your favourite corner of your home.'),
  (11, 'What''s a small win from today?'),
  (12, 'Which photo on your phone deserves to be printed?'),
  (13, 'What smell reminds you of being a kid?'),
  (14, 'What would your perfect Sunday look like?'),
  (15, 'Share the colour of your day.'),
  (16, 'What are you grateful for right now?'),
  (17, 'What''s one thing you learned today?'),
  (18, 'Which film would you live inside for a day?'),
  (19, 'What''s the best thing you heard today?'),
  (20, 'Show us your shoes today.'),
  (21, 'What tiny thing made today better?'),
  (22, 'Where did you feel calm today?'),
  (23, 'What''s on your bedside table?'),
  (24, 'Which friend do you wish was here right now?'),
  (25, 'What would you put in a time capsule today?'),
  (26, 'Describe today in three words.'),
  (27, 'What''s the sky like where you are?'),
  (28, 'What''s a memory that always makes you smile?'),
  (29, 'What''s your current comfort snack?'),
  (30, 'Show us something you made recently.'),
  (31, 'What''s a place you want to go back to?'),
  (32, 'What''s the last photo you took — and why?');

create table public.daily_answers (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  question_id int not null references public.daily_questions (id),
  body text not null default '' check (char_length(body) <= 500),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  skipped boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, user_id, day)
);
create index daily_answers_conversation_day_idx on public.daily_answers (conversation_id, day desc);
create index daily_answers_photo_idx on public.daily_answers (photo_path) where photo_path is not null;

-- ---------------------------------------------------------------------------
-- Photo streaks (optional, one-to-one conversations only; UTC days)
-- ---------------------------------------------------------------------------
create table public.photo_streaks (
  conversation_id uuid primary key references public.conversations (id) on delete cascade,
  enabled boolean not null default false,
  current_count int not null default 0,
  longest_count int not null default 0,
  last_complete_day date,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Presence, notifications, preferences
-- ---------------------------------------------------------------------------
create table public.user_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  share_presence boolean not null default true
);

create table public.notification_prefs (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  messages boolean not null default true,
  group_invites boolean not null default true,
  photo_replies boolean not null default true,
  letters boolean not null default true,
  capsules boolean not null default true,
  memories boolean not null default true,
  -- can people who know your username start a chat with you / invite you to groups?
  discoverable boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger notification_prefs_updated_at before update on public.notification_prefs
  for each row execute function public.set_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('message', 'group_invite', 'photo_reply', 'letter', 'capsule', 'memory')),
  conversation_id uuid references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete cascade,
  count int not null default 1,
  preview text not null default '' check (char_length(preview) <= 140),
  visible_at timestamptz not null default now(),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, visible_at desc);

create or replace function public.wants_notification(p_user uuid, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select case p_kind
                            when 'message' then messages when 'group_invite' then group_invites
                            when 'photo_reply' then photo_replies when 'letter' then letters
                            when 'capsule' then capsules when 'memory' then memories end
                     from public.notification_prefs where user_id = p_user), true);
$$;

-- Repeated chatter in one conversation collapses into a single unread notification.
create or replace function public.push_notification(p_user uuid, p_kind text, p_conversation uuid, p_message uuid,
                                                    p_actor uuid, p_preview text, p_visible_at timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare n_id uuid;
begin
  if p_kind in ('message', 'memory') then
    update public.notifications
       set count = count + 1, preview = left(coalesce(p_preview, ''), 140), actor_id = p_actor,
           message_id = p_message, visible_at = now(), updated_at = now()
     where user_id = p_user and kind = p_kind and conversation_id = p_conversation
       and read_at is null and visible_at <= now()
    returning id into n_id;
  end if;
  if n_id is null then
    insert into public.notifications (user_id, kind, conversation_id, message_id, actor_id, preview, visible_at)
    values (p_user, p_kind, p_conversation, p_message, p_actor, left(coalesce(p_preview, ''), 140), p_visible_at)
    returning id into n_id;
  end if;
  -- retention: notifications someone has already read are kept for 30 days
  delete from public.notifications where user_id = p_user and read_at < now() - interval '30 days';
  if p_visible_at <= now() then
    perform realtime.send(jsonb_build_object('notification_id', n_id), 'notification', 'user:' || p_user, true);
  end if;
end $$;

create or replace function public.display_name_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(display_name, ''), username, 'Someone') from public.profiles where id = p_user;
$$;

-- A short line posted by the booth itself ("Ana joined the group").
create or replace function public.post_system_message(p_conversation uuid, p_actor uuid, p_event text, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.messages (conversation_id, sender_id, kind, meta)
  values (p_conversation, p_actor, 'system', jsonb_build_object('event', p_event) || coalesce(p_extra, '{}'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Realtime fan-out (ids only; clients fetch the rows through RLS)
-- ---------------------------------------------------------------------------
create or replace function public.after_message_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mem record;
  k text;
  preview text;
begin
  perform realtime.send(jsonb_build_object('message_id', new.id, 'op', lower(tg_op)), 'message', 'conv:' || new.conversation_id, true);
  if tg_op = 'INSERT' then
    update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
    k := case
           when new.kind = 'system' then null
           when new.kind = 'letter' then 'letter'
           when new.reply_to is not null and new.kind in ('photo', 'polaroid') then 'photo_reply'
           else 'message' end;
    preview := case new.kind
      when 'text' then new.body
      when 'photo' then case when new.reply_to is not null then 'replied with a photo' else 'sent a photo' end
      when 'voice' then 'sent a voice note'
      when 'polaroid' then 'sent a Polaroid'
      when 'letter' then 'sent a letter'
      when 'capsule' then 'sent a time capsule'
      when 'strip' then 'started a group strip'
      else '' end;
  end if;
  for mem in select m.user_id, m.muted from public.conversation_members m
              where m.conversation_id = new.conversation_id and m.status = 'active' loop
    perform realtime.send(jsonb_build_object('conversation_id', new.conversation_id), 'inbox', 'user:' || mem.user_id, true);
    if k is not null and mem.user_id <> new.sender_id and not mem.muted and public.wants_notification(mem.user_id, k) then
      perform public.push_notification(mem.user_id, k, new.conversation_id, new.id, new.sender_id, preview);
    end if;
  end loop;
  return null;
end $$;
create trigger messages_after_insert after insert on public.messages
  for each row execute function public.after_message_change();
create trigger messages_after_update after update on public.messages
  for each row when (old.body is distinct from new.body or old.deleted_at is distinct from new.deleted_at
                     or old.edited_at is distinct from new.edited_at)
  execute function public.after_message_change();

create or replace function public.broadcast_conversation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  payload jsonb;
begin
  if tg_op = 'DELETE' then rec := old; else rec := new; end if;
  payload := jsonb_build_object('table', tg_table_name, 'op', lower(tg_op));
  if tg_table_name in ('message_reactions', 'letter_opens') then
    payload := payload || jsonb_build_object('message_id', rec.message_id, 'user_id', rec.user_id);
  elsif tg_table_name = 'message_receipts' then
    payload := payload || jsonb_build_object('user_id', rec.user_id, 'last_read_at', rec.last_read_at);
  end if;
  perform realtime.send(payload, tg_argv[0], 'conv:' || rec.conversation_id, true);
  return null;
end $$;
create trigger message_reactions_broadcast after insert or delete on public.message_reactions
  for each row execute function public.broadcast_conversation_event('reaction');
create trigger message_receipts_broadcast after insert or update on public.message_receipts
  for each row execute function public.broadcast_conversation_event('read');
create trigger letter_opens_broadcast after insert on public.letter_opens
  for each row execute function public.broadcast_conversation_event('letter_open');
create trigger memory_wall_broadcast after insert or update or delete on public.memory_wall_items
  for each row execute function public.broadcast_conversation_event('wall');
create trigger memory_albums_broadcast after insert or update or delete on public.memory_albums
  for each row execute function public.broadcast_conversation_event('wall');
create trigger daily_answers_broadcast after insert or update or delete on public.daily_answers
  for each row execute function public.broadcast_conversation_event('daily');
create trigger photo_streaks_broadcast after insert or update on public.photo_streaks
  for each row execute function public.broadcast_conversation_event('streak');

create or replace function public.after_member_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  next_owner uuid;
begin
  if tg_op = 'DELETE' then rec := old; else rec := new; end if;
  perform realtime.send(jsonb_build_object('conversation_id', rec.conversation_id), 'inbox', 'user:' || rec.user_id, true);
  if not exists (select 1 from public.conversations where id = rec.conversation_id) then return null; end if;
  perform realtime.send(jsonb_build_object('op', lower(tg_op), 'user_id', rec.user_id), 'members', 'conv:' || rec.conversation_id, true);
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.conversation_members where conversation_id = old.conversation_id and status = 'active') then
      -- nobody left: the conversation and everything in it goes
      delete from public.conversations where id = old.conversation_id;
      return null;
    end if;
    if old.role = 'owner' and old.status = 'active' then
      select user_id into next_owner from public.conversation_members
       where conversation_id = old.conversation_id and status = 'active'
       order by (role = 'admin') desc, joined_at limit 1;
      update public.conversation_members set role = 'owner'
       where conversation_id = old.conversation_id and user_id = next_owner;
    end if;
  end if;
  return null;
end $$;
create trigger conversation_members_after_change after insert or update or delete on public.conversation_members
  for each row execute function public.after_member_change();

-- A photo arriving in a chat lands on the memory wall and counts towards a streak.
create or replace function public.after_attachment_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  s public.photo_streaks;
  all_today boolean;
  next_count int;
begin
  if new.kind <> 'image' then return null; end if;
  select * into m from public.messages where id = new.message_id;
  if m.kind not in ('photo', 'polaroid', 'strip') then return null; end if;
  insert into public.memory_wall_items (conversation_id, added_by, source, message_id, attachment_id, path, width, height, caption, memory_date)
  values (new.conversation_id, new.uploader_id, 'message', new.message_id, new.id, new.path, new.width, new.height,
          left(m.body, 200), (m.created_at at time zone 'utc')::date);

  select * into s from public.photo_streaks where conversation_id = new.conversation_id;
  if found and s.enabled then
    update public.conversation_members set last_photo_day = current_date
     where conversation_id = new.conversation_id and user_id = new.uploader_id;
    select bool_and(last_photo_day is not distinct from current_date) into all_today
      from public.conversation_members where conversation_id = new.conversation_id and status = 'active';
    if all_today and s.last_complete_day is distinct from current_date then
      next_count := case when s.last_complete_day = current_date - 1 then s.current_count + 1 else 1 end;
      update public.photo_streaks
         set current_count = next_count, longest_count = greatest(longest_count, next_count),
             last_complete_day = current_date, updated_at = now()
       where conversation_id = new.conversation_id;
    end if;
  end if;
  return null;
end $$;
create trigger message_attachments_after_insert after insert on public.message_attachments
  for each row execute function public.after_attachment_insert();

-- Uploads to the wall: the file must already be in the uploader's folder of this
-- conversation; albums must belong to the same conversation.
create or replace function public.before_wall_item_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.conversation_id <> old.conversation_id or new.added_by <> old.added_by or new.path <> old.path
       or new.source <> old.source or new.message_id is distinct from old.message_id
       or new.attachment_id is distinct from old.attachment_id then
      raise exception 'Only the caption, album, date and pin of a memory can change';
    end if;
  elsif new.source = 'upload' then
    if new.path not like new.conversation_id::text || '/' || new.added_by::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'message-media'
                        and o.name = new.path and o.owner_id = new.added_by::text) then
      raise exception 'Upload the photo before adding it to the wall';
    end if;
    if (select count(*) from public.memory_wall_items where added_by = new.added_by and source = 'upload'
          and created_at > now() - interval '1 hour') >= 200 then
      raise exception 'Rate limit exceeded, please slow down' using errcode = 'P0429';
    end if;
    new.message_id := null; new.attachment_id := null;
  end if;
  if new.album_id is not null and not exists (
       select 1 from public.memory_albums a where a.id = new.album_id and a.conversation_id = new.conversation_id) then
    raise exception 'That album belongs to another conversation';
  end if;
  return new;
end $$;
create trigger memory_wall_before_write before insert or update on public.memory_wall_items
  for each row execute function public.before_wall_item_write();

create or replace function public.after_wall_item_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mem record;
  actor uuid := coalesce(auth.uid(), new.added_by);
  preview text;
begin
  if tg_op = 'INSERT' and new.source = 'upload' then preview := 'added a photo to your memory wall';
  elsif tg_op = 'UPDATE' and new.pinned and not old.pinned then preview := 'pinned a memory';
  else return null;
  end if;
  for mem in select user_id, muted from public.conversation_members
              where conversation_id = new.conversation_id and status = 'active' and user_id <> actor loop
    if not mem.muted and public.wants_notification(mem.user_id, 'memory') then
      perform public.push_notification(mem.user_id, 'memory', new.conversation_id, new.message_id, actor, preview);
    end if;
  end loop;
  return null;
end $$;
create trigger memory_wall_after_write after insert or update on public.memory_wall_items
  for each row execute function public.after_wall_item_write();

-- ---------------------------------------------------------------------------
-- Reading media: what a member may see
-- ---------------------------------------------------------------------------
create or replace function public.can_read_message_media(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.message_attachments a
                  where a.path = p_name and public.message_content_visible(a.message_id))
      or exists (select 1 from public.memory_wall_items w
                  where w.path = p_name and public.is_conversation_member(w.conversation_id))
      or exists (select 1 from public.conversations c
                  where c.avatar_path = p_name
                    and (public.is_conversation_member(c.id) or public.is_conversation_invitee(c.id)))
      or exists (select 1 from public.daily_answers d
                  where d.photo_path = p_name and public.is_conversation_member(d.conversation_id));
$$;

-- ---------------------------------------------------------------------------
-- Who can be contacted
-- ---------------------------------------------------------------------------
create or replace function public.can_contact(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_user <> auth.uid()
     and exists (select 1 from public.profiles where id = p_user)
     and (coalesce((select discoverable from public.notification_prefs where user_id = p_user), true)
          or public.shares_conversation_with(p_user)
          or exists (select 1 from public.room_members a join public.room_members b on b.room_id = a.room_id
                      where a.user_id = auth.uid() and b.user_id = p_user));
$$;

-- Exact username lookup (no browsing or prefix search, so the directory can't be scraped).
create or replace function public.find_person(p_username text)
returns table (id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path
    from public.profiles p
   where auth.uid() is not null
     and p.username = lower(btrim(ltrim(btrim(coalesce(p_username, '')), '@')))
     and p.id <> auth.uid()
     and coalesce((select discoverable from public.notification_prefs np where np.user_id = p.id), true);
$$;

-- People you already know: co-members of your conversations and shared rooms.
create or replace function public.my_contacts()
returns table (id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select distinct p.id, p.username, p.display_name, p.avatar_path
    from public.profiles p
   where p.id <> auth.uid()
     and (p.id in (select b.user_id from public.conversation_members a
                     join public.conversation_members b on b.conversation_id = a.conversation_id
                    where a.user_id = auth.uid() and a.status = 'active' and b.status = 'active')
          or p.id in (select b.user_id from public.room_members a
                        join public.room_members b on b.room_id = a.room_id
                       where a.user_id = auth.uid()))
   limit 200;
$$;

-- ---------------------------------------------------------------------------
-- Starting conversations and managing groups
-- ---------------------------------------------------------------------------
create or replace function public.start_direct(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  k text;
  conv uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.can_contact(p_user) then raise exception 'You can''t start a chat with this person'; end if;
  k := least(me::text, p_user::text) || ':' || greatest(me::text, p_user::text);
  select id into conv from public.conversations where direct_key = k;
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

create or replace function public.invite_member_internal(p_conversation uuid, p_user uuid, p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if (select count(*) from public.conversation_members where conversation_id = p_conversation) >= 50 then
    raise exception 'A group can have up to 50 people';
  end if;
  insert into public.conversation_members (conversation_id, user_id, role, status, invited_by)
  values (p_conversation, p_user, 'member', 'invited', p_by)
  on conflict (conversation_id, user_id) do nothing;
  if found then
    select title into t from public.conversations where id = p_conversation;
    if public.wants_notification(p_user, 'group_invite') then
      perform public.push_notification(p_user, 'group_invite', p_conversation, null, p_by, 'invited you to “' || t || '”');
    end if;
  end if;
end $$;

create or replace function public.create_group(p_title text, p_members uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  conv uuid;
  u uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'Give the group a name (up to 60 characters)'; end if;
  if coalesce(array_length(p_members, 1), 0) > 49 then raise exception 'A group can have up to 50 people'; end if;
  insert into public.conversations (kind, title, created_by, invite_code)
  values ('group', btrim(p_title), me, public.random_token(12)) returning id into conv;
  insert into public.conversation_members (conversation_id, user_id, role) values (conv, me, 'owner');
  perform public.post_system_message(conv, me, 'created', jsonb_build_object('title', btrim(p_title)));
  foreach u in array coalesce(p_members, '{}') loop
    if u <> me then
      if not public.can_contact(u) then raise exception 'One of the people you picked can''t be invited'; end if;
      perform public.invite_member_internal(conv, u, me);
    end if;
  end loop;
  return conv;
end $$;

create or replace function public.invite_to_group(p_conversation uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.conversation_role(p_conversation) is null then raise exception 'You are not in this group' using errcode = '42501'; end if;
  if (select kind from public.conversations where id = p_conversation) <> 'group' then raise exception 'Only groups take invitations'; end if;
  if exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = p_user) then
    raise exception 'They are already in this group (or invited)';
  end if;
  if not public.can_contact(p_user) then raise exception 'You can''t invite this person'; end if;
  perform public.invite_member_internal(p_conversation, p_user, auth.uid());
end $$;

create or replace function public.respond_to_invite(p_conversation uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.is_conversation_invitee(p_conversation) then raise exception 'There is no invitation to answer'; end if;
  delete from public.notifications where user_id = me and conversation_id = p_conversation and kind = 'group_invite';
  if p_accept then
    update public.conversation_members set status = 'active', joined_at = now()
     where conversation_id = p_conversation and user_id = me;
    perform public.post_system_message(p_conversation, me, 'joined');
  else
    delete from public.conversation_members where conversation_id = p_conversation and user_id = me;
  end if;
end $$;

create or replace function public.preview_group_invite(p_code text)
returns table (conversation_id uuid, title text, member_count int, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.title,
         (select count(*)::int from public.conversation_members m where m.conversation_id = c.id and m.status = 'active'),
         exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid() and m.status = 'active')
    from public.conversations c
   where c.kind = 'group' and c.invite_code = p_code and auth.uid() is not null;
$$;

create or replace function public.join_group(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  conv uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select id into conv from public.conversations where kind = 'group' and invite_code = p_code;
  if conv is null then raise exception 'This invitation is invalid or has been reset'; end if;
  if public.is_conversation_member(conv) then return conv; end if;
  if public.is_conversation_invitee(conv) then
    perform public.respond_to_invite(conv, true);
    return conv;
  end if;
  if (select count(*) from public.conversation_members where conversation_id = conv) >= 50 then
    raise exception 'This group is full';
  end if;
  insert into public.conversation_members (conversation_id, user_id, role) values (conv, me, 'member');
  perform public.post_system_message(conv, me, 'joined');
  return conv;
end $$;

create or replace function public.reset_group_invite(p_conversation uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if coalesce(public.conversation_role(p_conversation), '') not in ('owner', 'admin') then
    raise exception 'Only group admins can reset the invite link' using errcode = '42501';
  end if;
  code := public.random_token(12);
  update public.conversations set invite_code = code where id = p_conversation and kind = 'group';
  return code;
end $$;

create or replace function public.update_group(p_conversation uuid, p_title text default null, p_avatar_path text default null, p_clear_avatar boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if coalesce(public.conversation_role(p_conversation), '') not in ('owner', 'admin') then
    raise exception 'Only group admins can change the group' using errcode = '42501';
  end if;
  if p_title is not null then
    if char_length(btrim(p_title)) not between 1 and 60 then raise exception 'Give the group a name (up to 60 characters)'; end if;
    update public.conversations set title = btrim(p_title) where id = p_conversation and kind = 'group';
    perform public.post_system_message(p_conversation, me, 'renamed', jsonb_build_object('title', btrim(p_title)));
  end if;
  if p_avatar_path is not null then
    if p_avatar_path not like p_conversation::text || '/' || me::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'message-media' and o.name = p_avatar_path and o.owner_id = me::text) then
      raise exception 'Upload the picture first';
    end if;
    update public.conversations set avatar_path = p_avatar_path where id = p_conversation and kind = 'group';
  elsif p_clear_avatar then
    update public.conversations set avatar_path = null where id = p_conversation and kind = 'group';
  end if;
  perform realtime.send(jsonb_build_object('conversation_id', p_conversation), 'conversation', 'conv:' || p_conversation, true);
end $$;

create or replace function public.set_member_role(p_conversation uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.conversation_role(p_conversation) is distinct from 'owner' then
    raise exception 'Only the group owner can change roles' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') or p_user = auth.uid() then raise exception 'That role change is not allowed'; end if;
  update public.conversation_members set role = p_role
   where conversation_id = p_conversation and user_id = p_user and status = 'active';
end $$;

create or replace function public.remove_member(p_conversation uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  my_role text := public.conversation_role(p_conversation);
  their_role text;
begin
  select role into their_role from public.conversation_members where conversation_id = p_conversation and user_id = p_user;
  if their_role is null then return; end if;
  if (select kind from public.conversations where id = p_conversation) <> 'group'
     or coalesce(my_role, '') not in ('owner', 'admin') or p_user = auth.uid()
     or their_role = 'owner' or (their_role = 'admin' and my_role <> 'owner') then
    raise exception 'You don''t have permission to remove this person' using errcode = '42501';
  end if;
  delete from public.conversation_members where conversation_id = p_conversation and user_id = p_user;
  delete from public.notifications where user_id = p_user and conversation_id = p_conversation;
  perform public.post_system_message(p_conversation, auth.uid(), 'removed', jsonb_build_object('user_id', p_user, 'name', public.display_name_of(p_user)));
end $$;

create or replace function public.leave_conversation(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if public.conversation_role(p_conversation) is null then return; end if;
  if (select kind from public.conversations where id = p_conversation) <> 'group' then
    raise exception 'One-to-one chats can''t be left — clear the history instead';
  end if;
  if (select count(*) from public.conversation_members where conversation_id = p_conversation and status = 'active') > 1 then
    perform public.post_system_message(p_conversation, me, 'left');
  end if;
  delete from public.notifications where user_id = me and conversation_id = p_conversation;
  delete from public.conversation_members where conversation_id = p_conversation and user_id = me;
end $$;

-- "Delete chat for me": hides everything sent so far, keeps the conversation going.
create or replace function public.clear_history(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conversation_member(p_conversation) then raise exception 'You are not in this conversation'; end if;
  update public.conversation_members set cleared_at = now()
   where conversation_id = p_conversation and user_id = auth.uid();
  delete from public.notifications where user_id = auth.uid() and conversation_id = p_conversation;
end $$;

-- ---------------------------------------------------------------------------
-- Sending, editing, deleting
-- ---------------------------------------------------------------------------
-- Attach files the caller already uploaded to <conversation>/<caller>/ in message-media.
-- Type and size come from the stored object, not from the client.
create or replace function public.attach_media(p_message uuid, p_conversation uuid, p_items jsonb, p_strip boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  item jsonb;
  md jsonb;
  mime text;
  a_kind text;
begin
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 10 then
    raise exception 'Too many attachments';
  end if;
  for item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if jsonb_typeof(item) <> 'object' or coalesce(item ->> 'path', '') not like p_conversation::text || '/' || me::text || '/%' then
      raise exception 'Attachments must be uploaded to this conversation first';
    end if;
    select o.metadata into md from storage.objects o
     where o.bucket_id = 'message-media' and o.name = item ->> 'path' and o.owner_id = me::text;
    if md is null then raise exception 'Attachment upload not found'; end if;
    mime := lower(btrim(split_part(coalesce(md ->> 'mimetype', ''), ';', 1)));
    a_kind := case when mime in ('image/jpeg', 'image/png', 'image/webp') then 'image'
                   when mime in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav') then 'audio' end;
    if a_kind is null then raise exception 'Unsupported file type'; end if;
    insert into public.message_attachments (message_id, conversation_id, uploader_id, path, kind, mime, size_bytes,
                                            width, height, duration_ms, slot)
    values (p_message, p_conversation, me, item ->> 'path', a_kind, mime, coalesce(public.try_int(md ->> 'size'), 0),
            public.try_int(item ->> 'width'), public.try_int(item ->> 'height'), public.try_int(item ->> 'duration_ms'),
            case when p_strip then public.try_int(item ->> 'slot') end);
  end loop;
end $$;

create or replace function public.send_message(
  p_conversation uuid, p_kind text, p_body text default '', p_reply_to uuid default null,
  p_meta jsonb default '{}'::jsonb, p_attachments jsonb default '[]'::jsonb, p_client_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  msg_id uuid;
  n_images int;
  n_audio int;
  long_audio int;
  body text := coalesce(p_body, '');
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.is_conversation_member(p_conversation) then
    raise exception 'You are not in this conversation' using errcode = '42501';
  end if;
  if p_kind not in ('text', 'photo', 'voice', 'polaroid', 'strip') then raise exception 'Unsupported message type'; end if;
  if p_client_id is not null then
    select id into msg_id from public.messages where sender_id = me and client_id = p_client_id;
    if msg_id is not null then return msg_id; end if; -- a retried send
  end if;
  if p_reply_to is not null and not exists (
       select 1 from public.messages r where r.id = p_reply_to and r.conversation_id = p_conversation
          and r.created_at >= public.member_since(p_conversation)) then
    raise exception 'You can only reply to messages in this conversation';
  end if;
  if jsonb_typeof(coalesce(p_meta, '{}'::jsonb)) <> 'object' then raise exception 'Invalid message details'; end if;

  insert into public.messages (conversation_id, sender_id, kind, body, reply_to, meta, client_id)
  values (p_conversation, me, p_kind, body, p_reply_to, coalesce(p_meta, '{}'::jsonb) - 'event', p_client_id)
  returning id into msg_id;
  perform public.attach_media(msg_id, p_conversation, p_attachments, p_kind = 'strip');

  select count(*) filter (where kind = 'image'), count(*) filter (where kind = 'audio'),
         count(*) filter (where kind = 'audio' and coalesce(duration_ms, 0) > 60000)
    into n_images, n_audio, long_audio
    from public.message_attachments where message_id = msg_id;
  if p_kind = 'text' and (char_length(btrim(body)) = 0 or n_images + n_audio > 0) then raise exception 'Write something first'; end if;
  if p_kind = 'photo' and (n_images < 1 or n_audio > 0) then raise exception 'Add at least one photo'; end if;
  if p_kind = 'voice' and (n_audio <> 1 or n_images > 0) then raise exception 'A voice note needs one recording'; end if;
  if p_kind = 'polaroid' and (n_images <> 1 or n_audio > 1 or long_audio > 0) then
    raise exception 'A Polaroid needs one photo and at most one voice note of up to a minute';
  end if;
  if p_kind = 'strip' and (coalesce(public.try_int(p_meta ->> 'slots'), 0) not between 2 and 8 or n_audio > 0
                           or n_images > coalesce(public.try_int(p_meta ->> 'slots'), 0)) then
    raise exception 'A group strip has 2 to 8 frames';
  end if;
  return msg_id;
end $$;

-- Group strips: any member fills an empty frame with their own photo.
create or replace function public.add_strip_photo(p_message uuid, p_slot int, p_attachment jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or m.kind <> 'strip' or m.deleted_at is not null or not public.message_content_visible(p_message) then
    raise exception 'Strip not found';
  end if;
  if p_slot is null or p_slot < 0 or p_slot >= coalesce(public.try_int(m.meta ->> 'slots'), 0) then
    raise exception 'That frame does not exist';
  end if;
  if exists (select 1 from public.message_attachments where message_id = p_message and slot = p_slot) then
    raise exception 'Someone already filled that frame';
  end if;
  perform public.attach_media(p_message, m.conversation_id,
                              jsonb_build_array(coalesce(p_attachment, '{}'::jsonb) || jsonb_build_object('slot', p_slot)), true);
  perform realtime.send(jsonb_build_object('message_id', p_message, 'op', 'update'), 'message', 'conv:' || m.conversation_id, true);
end $$;

create or replace function public.edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or m.sender_id <> auth.uid() or not public.is_conversation_member(m.conversation_id) then
    raise exception 'You can only edit your own messages' using errcode = '42501';
  end if;
  if m.deleted_at is not null then raise exception 'This message was deleted'; end if;
  if m.kind not in ('text', 'photo', 'voice', 'polaroid', 'strip') then raise exception 'This kind of message can''t be edited'; end if;
  if m.created_at < now() - interval '24 hours' then raise exception 'Messages can be edited for 24 hours after sending'; end if;
  if char_length(coalesce(p_body, '')) > 4000 then raise exception 'That message is too long'; end if;
  if m.kind = 'text' and char_length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'A message can''t be empty'; end if;
  update public.messages set body = coalesce(p_body, ''), edited_at = now() where id = p_message;
end $$;

-- Deletes for everyone. Returns the storage paths whose files the caller should remove.
create or replace function public.delete_message(p_message uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  my_role text;
  paths text[];
begin
  select * into m from public.messages where id = p_message;
  if not found then raise exception 'Message not found'; end if;
  my_role := public.conversation_role(m.conversation_id);
  if my_role is null or m.kind = 'system'
     or (m.sender_id <> auth.uid()
         and not (my_role in ('owner', 'admin') and (select kind from public.conversations where id = m.conversation_id) = 'group')) then
    raise exception 'You can only delete your own messages' using errcode = '42501';
  end if;
  if m.deleted_at is not null then return '{}'; end if;
  select coalesce(array_agg(path), '{}') into paths from public.message_attachments where message_id = p_message;
  delete from public.message_attachments where message_id = p_message;
  delete from public.digital_letters where message_id = p_message;
  delete from public.time_capsules where message_id = p_message;
  delete from public.message_reactions where message_id = p_message;
  delete from public.letter_opens where message_id = p_message;
  delete from public.notifications where message_id = p_message;
  update public.messages set body = '', meta = '{}'::jsonb, deleted_at = now() where id = p_message;
  return paths;
end $$;

create or replace function public.send_letter(
  p_conversation uuid, p_envelope text, p_paper text, p_font text, p_ink text, p_body text,
  p_stickers jsonb default '[]'::jsonb, p_signature jsonb default null, p_client_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  msg_id uuid;
  s jsonb;
begin
  if not public.is_conversation_member(p_conversation) then
    raise exception 'You are not in this conversation' using errcode = '42501';
  end if;
  if p_client_id is not null then
    select id into msg_id from public.messages where sender_id = me and client_id = p_client_id;
    if msg_id is not null then return msg_id; end if;
  end if;
  if jsonb_typeof(coalesce(p_stickers, '[]'::jsonb)) <> 'array' then raise exception 'Invalid stickers'; end if;
  for s in select value from jsonb_array_elements(coalesce(p_stickers, '[]'::jsonb)) loop
    if jsonb_typeof(s) <> 'object' or coalesce(s ->> 'id', '') !~ '^[a-z0-9-]{1,32}$' then raise exception 'Invalid sticker'; end if;
  end loop;
  insert into public.messages (conversation_id, sender_id, kind, meta, client_id)
  values (p_conversation, me, 'letter', jsonb_build_object('envelope', p_envelope), p_client_id)
  returning id into msg_id;
  insert into public.digital_letters (message_id, conversation_id, envelope, paper, font, ink, body, stickers, signature)
  values (msg_id, p_conversation, p_envelope, p_paper, p_font, coalesce(p_ink, '#1c1a17'), coalesce(p_body, ''),
          coalesce(p_stickers, '[]'::jsonb), p_signature);
  return msg_id;
end $$;

create or replace function public.open_letter(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare conv uuid;
begin
  select conversation_id into conv from public.digital_letters where message_id = p_message;
  if conv is null or not public.message_content_visible(p_message) then raise exception 'Letter not found'; end if;
  insert into public.letter_opens (message_id, conversation_id, user_id) values (p_message, conv, auth.uid())
  on conflict do nothing;
end $$;

create or replace function public.send_capsule(
  p_conversation uuid, p_unlock_at timestamptz, p_design text, p_body text,
  p_attachments jsonb default '[]'::jsonb, p_client_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  msg_id uuid;
  n int;
  mem record;
begin
  if not public.is_conversation_member(p_conversation) then
    raise exception 'You are not in this conversation' using errcode = '42501';
  end if;
  if p_client_id is not null then
    select id into msg_id from public.messages where sender_id = me and client_id = p_client_id;
    if msg_id is not null then return msg_id; end if;
  end if;
  if p_unlock_at is null or p_unlock_at < now() + interval '1 minute' then raise exception 'Pick an unlock time in the future'; end if;
  if p_unlock_at > now() + interval '10 years' then raise exception 'Time capsules can stay sealed for up to 10 years'; end if;
  insert into public.messages (conversation_id, sender_id, kind, meta, client_id)
  values (p_conversation, me, 'capsule', jsonb_build_object('unlock_at', p_unlock_at, 'design', p_design), p_client_id)
  returning id into msg_id;
  insert into public.time_capsules (message_id, conversation_id, sender_id, unlock_at, design, body)
  values (msg_id, p_conversation, me, p_unlock_at, p_design, coalesce(p_body, ''));
  perform public.attach_media(msg_id, p_conversation, p_attachments, false);
  select count(*) into n from public.message_attachments where message_id = msg_id and kind = 'image';
  if n > 6 or exists (select 1 from public.message_attachments where message_id = msg_id and kind <> 'image') then
    raise exception 'A time capsule holds up to 6 photos';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 and n = 0 then raise exception 'Write something or add a photo'; end if;
  -- the "it's open" notification becomes visible by itself when the database clock reaches unlock_at
  for mem in select user_id, muted from public.conversation_members
              where conversation_id = p_conversation and status = 'active' and user_id <> me loop
    if not mem.muted and public.wants_notification(mem.user_id, 'capsule') then
      perform public.push_notification(mem.user_id, 'capsule', p_conversation, msg_id, me, 'Your time capsule is ready to open', p_unlock_at);
    end if;
  end loop;
  return msg_id;
end $$;

-- Read cursor. p_up_to is the newest message the reader has actually displayed.
create or replace function public.mark_read(p_conversation uuid, p_up_to timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t timestamptz := least(coalesce(p_up_to, now()), now());
begin
  if not public.is_conversation_member(p_conversation) then return; end if;
  insert into public.message_receipts (conversation_id, user_id, last_read_at) values (p_conversation, me, t)
  on conflict (conversation_id, user_id) do update set last_read_at = greatest(public.message_receipts.last_read_at, excluded.last_read_at)
  where public.message_receipts.last_read_at < excluded.last_read_at;
  update public.notifications set read_at = now()
   where user_id = me and conversation_id = p_conversation and read_at is null and visible_at <= now()
     and kind in ('message', 'photo_reply', 'letter');
end $$;

-- ---------------------------------------------------------------------------
-- Inbox
-- ---------------------------------------------------------------------------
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
         (select up.last_seen_at from public.user_presence up where up.user_id = o.id and up.share_presence),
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

create or replace function public.search_messages(p_query text)
returns table (id uuid, conversation_id uuid, sender_id uuid, kind text, body text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.conversation_id, m.sender_id, m.kind, left(m.body, 200), m.created_at
    from public.messages m
   where char_length(btrim(coalesce(p_query, ''))) >= 2
     and m.deleted_at is null and m.kind in ('text', 'photo', 'voice', 'polaroid', 'strip')
     and m.body ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
   order by m.created_at desc
   limit 40;
$$;

-- ---------------------------------------------------------------------------
-- Daily question, streaks, presence
-- ---------------------------------------------------------------------------
create or replace function public.daily_question_today()
returns table (id int, prompt text, day date)
language sql stable security definer set search_path = '' as $$
  select q.id, q.prompt, current_date from public.daily_questions q
   order by q.id
   offset ((((current_date - date '2026-01-01') % (select count(*) from public.daily_questions)::int)
            + (select count(*) from public.daily_questions)::int) % (select count(*) from public.daily_questions)::int)
   limit 1;
$$;

create or replace function public.set_daily_question(p_conversation uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conversation_member(p_conversation) then raise exception 'You are not in this conversation'; end if;
  update public.conversations set daily_question = p_on where id = p_conversation and daily_question is distinct from p_on;
  if found then
    perform public.post_system_message(p_conversation, auth.uid(), case when p_on then 'daily_on' else 'daily_off' end);
  end if;
end $$;

create or replace function public.answer_daily(p_conversation uuid, p_body text default '', p_photo_path text default null, p_skip boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  q record;
begin
  if not public.is_conversation_member(p_conversation) then raise exception 'You are not in this conversation'; end if;
  if not (select daily_question from public.conversations where id = p_conversation) then
    raise exception 'The daily question is turned off here';
  end if;
  if p_photo_path is not null and (p_photo_path not like p_conversation::text || '/' || me::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'message-media' and o.name = p_photo_path and o.owner_id = me::text)) then
    raise exception 'Upload the photo first';
  end if;
  if not p_skip and char_length(btrim(coalesce(p_body, ''))) = 0 and p_photo_path is null then
    raise exception 'Write an answer, add a photo, or skip';
  end if;
  select * into q from public.daily_question_today();
  insert into public.daily_answers (conversation_id, user_id, day, question_id, body, photo_path, skipped)
  values (p_conversation, me, q.day, q.id, case when p_skip then '' else coalesce(p_body, '') end,
          case when p_skip then null else p_photo_path end, p_skip)
  on conflict (conversation_id, user_id, day) do update
    set body = excluded.body, photo_path = excluded.photo_path, skipped = excluded.skipped, updated_at = now();
end $$;

create or replace function public.set_streaks(p_conversation uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conversation_member(p_conversation) then raise exception 'You are not in this conversation'; end if;
  if (select kind from public.conversations where id = p_conversation) <> 'direct' then
    raise exception 'Photo streaks are for one-to-one chats';
  end if;
  insert into public.photo_streaks (conversation_id, enabled) values (p_conversation, p_on)
  on conflict (conversation_id) do update
    set enabled = excluded.enabled,
        current_count = case when excluded.enabled then public.photo_streaks.current_count else 0 end,
        last_complete_day = case when excluded.enabled then public.photo_streaks.last_complete_day end,
        updated_at = now();
  update public.conversation_members set last_photo_day = null where conversation_id = p_conversation and not p_on;
  perform public.post_system_message(p_conversation, auth.uid(), case when p_on then 'streak_on' else 'streak_off' end);
end $$;

create or replace function public.heartbeat()
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.user_presence (user_id, last_seen_at) select auth.uid(), now() where auth.uid() is not null
  on conflict (user_id) do update set last_seen_at = now();
$$;

create or replace function public.set_presence_sharing(p_on boolean)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.user_presence (user_id, share_presence) select auth.uid(), p_on where auth.uid() is not null
  on conflict (user_id) do update set share_presence = p_on;
$$;

-- Files of a user in message-media (account deletion; service role only).
create or replace function public.user_message_media(p_user uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select name from storage.objects where bucket_id = 'message-media' and owner_id = p_user::text;
$$;

-- The caller's own uploads that nothing references any more (e.g. after a group was deleted).
create or replace function public.my_orphan_message_media()
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
   where o.bucket_id = 'message-media' and o.owner_id = auth.uid()::text
     and o.created_at < now() - interval '1 hour'
     and not exists (select 1 from public.message_attachments a where a.path = o.name)
     and not exists (select 1 from public.memory_wall_items w where w.path = o.name)
     and not exists (select 1 from public.conversations c where c.avatar_path = o.name)
     and not exists (select 1 from public.daily_answers d where d.photo_path = o.name);
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_receipts enable row level security;
alter table public.saved_messages enable row level security;
alter table public.digital_letters enable row level security;
alter table public.letter_opens enable row level security;
alter table public.memory_albums enable row level security;
alter table public.memory_wall_items enable row level security;
alter table public.time_capsules enable row level security;
alter table public.daily_questions enable row level security;
alter table public.daily_answers enable row level security;
alter table public.photo_streaks enable row level security;
alter table public.user_presence enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.notifications enable row level security;

create policy "conversations visible to members and invitees" on public.conversations
  for select to authenticated using (public.is_conversation_member(id) or public.is_conversation_invitee(id));

create policy "members see each other" on public.conversation_members
  for select to authenticated using (user_id = (select auth.uid()) or public.is_conversation_member(conversation_id));
create policy "members mute their own membership" on public.conversation_members
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "messages visible since joining" on public.messages
  for select to authenticated using (created_at >= public.member_since(conversation_id));

create policy "attachments visible with their message" on public.message_attachments
  for select to authenticated using (public.message_content_visible(message_id));

create policy "reactions visible to members" on public.message_reactions
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "members react" on public.message_reactions
  for insert to authenticated with check (user_id = (select auth.uid()) and public.message_content_visible(message_id));
create policy "members remove their reactions" on public.message_reactions
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "receipts visible to members" on public.message_receipts
  for select to authenticated using (public.is_conversation_member(conversation_id));

create policy "saved messages are personal" on public.saved_messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy "save visible messages" on public.saved_messages
  for insert to authenticated with check (user_id = (select auth.uid()) and public.message_content_visible(message_id));
create policy "unsave" on public.saved_messages
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "letters visible with their message" on public.digital_letters
  for select to authenticated using (public.message_content_visible(message_id));
create policy "letter opens visible to members" on public.letter_opens
  for select to authenticated using (public.is_conversation_member(conversation_id));

-- Sealed until the database clock says otherwise (the sender can always see their own).
create policy "capsules sealed until unlock" on public.time_capsules
  for select to authenticated using (public.message_content_visible(message_id));

create policy "albums visible to members" on public.memory_albums
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "members create albums" on public.memory_albums
  for insert to authenticated with check (created_by = (select auth.uid()) and public.is_conversation_member(conversation_id));
create policy "members rename albums" on public.memory_albums
  for update to authenticated using (public.is_conversation_member(conversation_id))
  with check (public.is_conversation_member(conversation_id));
create policy "creator or admins delete albums" on public.memory_albums
  for delete to authenticated using (public.is_conversation_member(conversation_id)
    and (created_by = (select auth.uid()) or public.conversation_role(conversation_id) in ('owner', 'admin')));

create policy "wall visible to members" on public.memory_wall_items
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "members add photos to the wall" on public.memory_wall_items
  for insert to authenticated with check (added_by = (select auth.uid()) and source = 'upload'
    and public.is_conversation_member(conversation_id));
create policy "members caption, pin and sort the wall" on public.memory_wall_items
  for update to authenticated using (public.is_conversation_member(conversation_id))
  with check (public.is_conversation_member(conversation_id));
create policy "adder or admins remove from the wall" on public.memory_wall_items
  for delete to authenticated using (public.is_conversation_member(conversation_id)
    and (added_by = (select auth.uid()) or public.conversation_role(conversation_id) in ('owner', 'admin')));

create policy "questions are public to members" on public.daily_questions
  for select to authenticated using (true);
create policy "answers visible to members" on public.daily_answers
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "take back your own answer" on public.daily_answers
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "streaks visible to members" on public.photo_streaks
  for select to authenticated using (public.is_conversation_member(conversation_id));

create policy "presence visible to people you talk to" on public.user_presence
  for select to authenticated using (user_id = (select auth.uid())
    or (share_presence and public.shares_conversation_with(user_id)));

create policy "own notification preferences" on public.notification_prefs
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own notifications once visible" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()) and visible_at <= now());
create policy "mark own notifications read" on public.notifications
  for update to authenticated using (user_id = (select auth.uid()) and visible_at <= now())
  with check (user_id = (select auth.uid()));
create policy "dismiss own notifications" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()) and visible_at <= now());

-- Table privileges: no anonymous access at all; writes only where a policy exists, and
-- only to the columns that may change.
revoke all on public.conversations, public.conversation_members, public.messages, public.message_attachments,
  public.message_reactions, public.message_receipts, public.saved_messages, public.digital_letters,
  public.letter_opens, public.memory_albums, public.memory_wall_items, public.time_capsules,
  public.daily_questions, public.daily_answers, public.photo_streaks, public.user_presence,
  public.notification_prefs, public.notifications from anon;
revoke insert, update, delete on public.conversations, public.conversation_members, public.messages,
  public.message_attachments, public.message_receipts, public.digital_letters, public.letter_opens,
  public.time_capsules, public.daily_questions, public.daily_answers, public.photo_streaks,
  public.user_presence, public.notifications, public.memory_wall_items, public.memory_albums from authenticated;
revoke update on public.message_reactions, public.saved_messages from authenticated;
grant update (muted) on public.conversation_members to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications, public.daily_answers to authenticated;
grant delete on public.memory_wall_items, public.memory_albums to authenticated;
grant insert on public.memory_albums to authenticated;
grant insert (conversation_id, source, path, width, height, caption, album_id, pinned, memory_date) on public.memory_wall_items to authenticated;
grant update (caption, pinned, album_id, memory_date) on public.memory_wall_items to authenticated;
grant update (name) on public.memory_albums to authenticated;

-- Internal helpers are not callable from the API.
revoke execute on function public.push_notification(uuid, text, uuid, uuid, uuid, text, timestamptz),
  public.post_system_message(uuid, uuid, text, jsonb), public.attach_media(uuid, uuid, jsonb, boolean),
  public.invite_member_internal(uuid, uuid, uuid), public.user_message_media(uuid),
  public.wants_notification(uuid, text) from public, anon, authenticated;
grant execute on function public.user_message_media(uuid) to service_role;

revoke execute on function public.start_direct(uuid), public.create_group(text, uuid[]), public.invite_to_group(uuid, uuid),
  public.respond_to_invite(uuid, boolean), public.preview_group_invite(text), public.join_group(text),
  public.reset_group_invite(uuid), public.update_group(uuid, text, text, boolean), public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid), public.leave_conversation(uuid), public.clear_history(uuid),
  public.send_message(uuid, text, text, uuid, jsonb, jsonb, text), public.add_strip_photo(uuid, int, jsonb),
  public.edit_message(uuid, text), public.delete_message(uuid),
  public.send_letter(uuid, text, text, text, text, text, jsonb, jsonb, text), public.open_letter(uuid),
  public.send_capsule(uuid, timestamptz, text, text, jsonb, text), public.mark_read(uuid, timestamptz),
  public.my_conversations(), public.search_messages(text), public.daily_question_today(),
  public.set_daily_question(uuid, boolean), public.answer_daily(uuid, text, text, boolean),
  public.set_streaks(uuid, boolean), public.heartbeat(), public.set_presence_sharing(boolean),
  public.find_person(text), public.my_contacts(), public.my_orphan_message_media() from public, anon;
grant execute on function public.start_direct(uuid), public.create_group(text, uuid[]), public.invite_to_group(uuid, uuid),
  public.respond_to_invite(uuid, boolean), public.preview_group_invite(text), public.join_group(text),
  public.reset_group_invite(uuid), public.update_group(uuid, text, text, boolean), public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid), public.leave_conversation(uuid), public.clear_history(uuid),
  public.send_message(uuid, text, text, uuid, jsonb, jsonb, text), public.add_strip_photo(uuid, int, jsonb),
  public.edit_message(uuid, text), public.delete_message(uuid),
  public.send_letter(uuid, text, text, text, text, text, jsonb, jsonb, text), public.open_letter(uuid),
  public.send_capsule(uuid, timestamptz, text, text, jsonb, text), public.mark_read(uuid, timestamptz),
  public.my_conversations(), public.search_messages(text), public.daily_question_today(),
  public.set_daily_question(uuid, boolean), public.answer_daily(uuid, text, text, boolean),
  public.set_streaks(uuid, boolean), public.heartbeat(), public.set_presence_sharing(boolean),
  public.find_person(text), public.my_contacts(), public.my_orphan_message_media() to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private message media
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('message-media', 'message-media', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "message media upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-media'
    and public.is_conversation_member(public.try_uuid((storage.foldername(name))[1]))
    and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy "message media read" on storage.objects for select to authenticated
  using (bucket_id = 'message-media'
    and (owner_id = (select auth.uid())::text or public.can_read_message_media(name)));
create policy "message media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'message-media'
    and ((storage.foldername(name))[2] = (select auth.uid())::text
         or public.conversation_role(public.try_uuid((storage.foldername(name))[1])) in ('owner', 'admin')));

-- ---------------------------------------------------------------------------
-- Realtime: private topics "conv:<id>" (members) and "user:<id>" (that user only)
-- ---------------------------------------------------------------------------
create or replace function public.message_topic_allowed(p_topic text, p_send boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_topic like 'conv:%' then
    return public.is_conversation_member(public.try_uuid(substring(p_topic from 6)));
  elsif p_topic like 'user:%' and not p_send then
    return substring(p_topic from 6) = auth.uid()::text;
  end if;
  return false;
end $$;

create policy "conversation and inbox channels" on realtime.messages
  for select to authenticated using (public.message_topic_allowed((select realtime.topic()), false));
create policy "members broadcast typing in their conversations" on realtime.messages
  for insert to authenticated with check (public.message_topic_allowed((select realtime.topic()), true));
