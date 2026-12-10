-- Private Realtime channels for shared rooms: only members may listen to or send
-- presence / broadcast messages on topic "room:<room_id>".
create or replace function public.room_topic_member(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare rid uuid;
begin
  if topic is null or topic not like 'room:%' then return false; end if;
  begin
    rid := substring(topic from 6)::uuid;
  exception when others then
    return false;
  end;
  return public.is_room_member(rid);
end $$;

create policy "room members receive room channel" on realtime.messages
  for select to authenticated using (public.room_topic_member((select realtime.topic())));
create policy "room members send on room channel" on realtime.messages
  for insert to authenticated with check (public.room_topic_member((select realtime.topic())));
