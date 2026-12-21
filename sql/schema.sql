-- Bang! live game. Run once in the Supabase SQL editor of the project the site
-- points at (config.js). Safe to run again: it keeps the game, and resets the
-- host code to whatever is on the line marked CHANGE THIS.
--
-- What anyone with the public key can do:
--   read bang_game (the public board: names, statuses, log, scores; no open targets or words)
--   call bang_card(token)        -> one card, only with that player's secret link token
--   call bang_admin_check(code)  -> true/false
--   call bang_load / bang_save   -> only with the host code
-- bang_secret and bang_cards have RLS on and no policies, so they are unreadable directly.

create table if not exists public.bang_game (
  id int primary key default 1 check (id = 1),
  version int not null default 0,
  state jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.bang_secret (
  id int primary key default 1 check (id = 1),
  code_hash text not null,
  state jsonb
);

create table if not exists public.bang_cards (
  token text primary key,
  view jsonb not null
);

alter table public.bang_game enable row level security;
alter table public.bang_secret enable row level security;
alter table public.bang_cards enable row level security;

drop policy if exists bang_game_read on public.bang_game;
create policy bang_game_read on public.bang_game for select to anon, authenticated using (true);

revoke all on public.bang_secret, public.bang_cards from anon, authenticated;
revoke insert, update, delete, truncate on public.bang_game from anon, authenticated;
grant select on public.bang_game to anon, authenticated;

insert into public.bang_game (id) values (1) on conflict (id) do nothing;

-- CHANGE THIS: pick a host code only you know (a few words is best), then run.
insert into public.bang_secret (id, code_hash)
values (1, encode(sha256(convert_to('CHANGE-ME-host-code', 'UTF8')), 'hex'))
on conflict (id) do update set code_hash = excluded.code_hash;

-- Live updates for the board, the cards and the TV.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bang_game') then
    alter publication supabase_realtime add table public.bang_game;
  end if;
end $$;

-- ---------- functions ----------

create or replace function public.bang_ok(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from bang_secret
    where id = 1 and code_hash = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex'));
$$;
revoke execute on function public.bang_ok(text) from public, anon, authenticated;

create or replace function public.bang_admin_check(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if bang_ok(p_code) then return true; end if;
  perform pg_sleep(1); -- slows down guessing
  return false;
end $$;

create or replace function public.bang_load(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not bang_ok(p_code) then perform pg_sleep(1); raise exception 'wrong code'; end if;
  select jsonb_build_object('version', g.version, 'state', s.state) into r
  from bang_game g cross join bang_secret s where g.id = 1 and s.id = 1;
  return r;
end $$;

-- Saves the whole game in one go. p_version must match the live version, so two
-- host devices can never silently overwrite each other. Returns the new version.
create or replace function public.bang_save(p_code text, p_version int, p_public jsonb, p_secret jsonb, p_cards jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not bang_ok(p_code) then perform pg_sleep(1); raise exception 'wrong code'; end if;
  select version into v from bang_game where id = 1 for update;
  if p_version is distinct from v then raise exception 'stale version %', v; end if;
  update bang_game set version = v + 1, state = p_public, updated_at = now() where id = 1;
  update bang_secret set state = p_secret where id = 1;
  delete from bang_cards where true;
  insert into bang_cards (token, view)
    select e->>'token', e->'view' from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) e
    where e->>'token' is not null;
  return v + 1;
end $$;

create or replace function public.bang_card(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select view from bang_cards where token = p_token;
$$;

revoke execute on function public.bang_admin_check(text), public.bang_load(text),
  public.bang_save(text, int, jsonb, jsonb, jsonb), public.bang_card(text) from public;
grant execute on function public.bang_admin_check(text), public.bang_load(text),
  public.bang_save(text, int, jsonb, jsonb, jsonb), public.bang_card(text) to anon, authenticated;
