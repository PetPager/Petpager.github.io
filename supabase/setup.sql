-- PetPager beeps: stores each phone's push address and when its pet will need it.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.pp_devices (
  id uuid primary key,
  sub jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.pp_beeps (
  device_id uuid not null references public.pp_devices(id) on delete cascade,
  at timestamptz not null,
  msg text not null
);
create index if not exists pp_beeps_at on public.pp_beeps(at);
alter table public.pp_devices enable row level security;
alter table public.pp_beeps enable row level security;
revoke all on public.pp_devices, public.pp_beeps from anon, authenticated;

-- The app calls this to save its push address + upcoming beeps (replaces old ones).
create or replace function public.pp_save(p_id uuid, p_sub jsonb, p_beeps jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare ep text := p_sub->>'endpoint'; host text; b jsonb; n int := 0;
begin
  if ep is null or length(ep) > 1000 or ep !~ '^https://' then raise exception 'bad endpoint'; end if;
  host := split_part(split_part(ep, '://', 2), '/', 1);
  if not (host = 'web.push.apple.com' or host = 'fcm.googleapis.com' or host like '%.push.services.mozilla.com'
          or host = 'updates.push.services.mozilla.com' or host like '%.notify.windows.com') then
    raise exception 'unknown push service';
  end if;
  if length(p_sub::text) > 2000 then raise exception 'too big'; end if;
  insert into pp_devices(id, sub, updated_at) values (p_id, p_sub, now())
    on conflict (id) do update set sub = excluded.sub, updated_at = now();
  delete from pp_beeps where device_id = p_id;
  for b in select * from jsonb_array_elements(coalesce(p_beeps, '[]'::jsonb)) loop
    n := n + 1;
    exit when n > 12;
    if (b->>'at')::timestamptz between now() - interval '5 minutes' and now() + interval '4 days' then
      insert into pp_beeps(device_id, at, msg) values (p_id, (b->>'at')::timestamptz, left(coalesce(b->>'msg', 'Your pet needs you!'), 120));
    end if;
  end loop;
end $$;

create or replace function public.pp_forget(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from pp_devices where id = p_id;
$$;

-- The beep sender calls this: takes the beeps that are due (each only once).
create or replace function public.pp_due()
returns table(device_id uuid, sub jsonb, msg text) language sql security definer set search_path = public as $$
  with d as (delete from pp_beeps where at <= now() returning device_id, at, msg)
  select distinct on (d.device_id) d.device_id, v.sub, d.msg
  from d join pp_devices v on v.id = d.device_id
  where d.at > now() - interval '30 minutes'
  order by d.device_id, d.at desc;
$$;

revoke all on function public.pp_save(uuid, jsonb, jsonb), public.pp_forget(uuid), public.pp_due() from public;
grant execute on function public.pp_save(uuid, jsonb, jsonb), public.pp_forget(uuid) to anon, authenticated;
grant execute on function public.pp_due() to service_role;

-- Forget phones that haven't opened the app in 60 days.
create or replace function public.pp_cleanup() returns void language sql security definer set search_path = public as $$
  delete from pp_devices where updated_at < now() - interval '60 days';
$$;
revoke all on function public.pp_cleanup() from public, anon, authenticated;

-- The beep sender (service role) may remove phones that unsubscribed.
grant select, delete on public.pp_devices, public.pp_beeps to service_role;
grant execute on function public.pp_cleanup() to service_role;

-- Run the beep sender every minute (replace REF with the project ref).
-- select cron.schedule('pp-beep', '* * * * *', $$ select net.http_post(url := 'https://REF.supabase.co/functions/v1/beep', body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000) $$);
