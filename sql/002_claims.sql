-- Self-serve bangs and call-outs. Run once in the Supabase SQL editor, after schema.sql.
-- Safe to run again.
--
-- A player's card files a claim with its secret token. The host's device picks
-- pending claims up, applies them with the game logic, and resolves them in the
-- same bang_save call that saves the result, so a claim can never apply twice.

create table if not exists public.bang_claims (
  id bigint generated always as identity primary key,
  token text not null,
  kind text not null check (kind in ('bang', 'callout')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected')),
  result jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists bang_claims_pending on public.bang_claims (id) where status = 'pending';
create index if not exists bang_claims_token on public.bang_claims (token, id desc);
alter table public.bang_claims enable row level security;
revoke all on public.bang_claims from anon, authenticated;

-- Bumped on every new claim, so the host hears about it over Realtime.
alter table public.bang_game add column if not exists claims int not null default 0;

-- ---------- player side (by card token) ----------

create or replace function public.bang_claim(p_token text, p_kind text, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if not exists (select 1 from bang_cards where token = p_token) then raise exception 'unknown card'; end if;
  if p_kind not in ('bang', 'callout') then raise exception 'bad claim'; end if;
  if jsonb_typeof(p_payload) <> 'object' or length(p_payload::text) > 300 then raise exception 'bad claim'; end if;
  if (select count(*) from bang_claims where token = p_token and status = 'pending') >= 3 then
    raise exception 'too many pending';
  end if;
  insert into bang_claims (token, kind, payload) values (p_token, p_kind, p_payload) returning id into new_id;
  update bang_game set claims = claims + 1 where id = 1;
  return new_id;
end $$;

create or replace function public.bang_claim_status(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'status', status, 'result', result) order by id desc), '[]'::jsonb)
  from (select * from bang_claims where token = p_token order by id desc limit 5) c;
$$;

-- ---------- host side (by host code) ----------

create or replace function public.bang_claims_pending(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not bang_ok(p_code) then perform pg_sleep(1); raise exception 'wrong code'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'token', token, 'kind', kind, 'payload', payload, 'created_at', created_at) order by id), '[]'::jsonb)
    into r from bang_claims where status = 'pending';
  return r;
end $$;

-- bang_save gains p_resolved: [{id, status, result}], applied in the same transaction.
drop function if exists public.bang_save(text, int, jsonb, jsonb, jsonb);
create or replace function public.bang_save(p_code text, p_version int, p_public jsonb, p_secret jsonb, p_cards jsonb, p_resolved jsonb default null)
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
  update bang_claims c set status = r->>'status', result = r->'result', resolved_at = now()
    from jsonb_array_elements(coalesce(p_resolved, '[]'::jsonb)) r
    where c.id = (r->>'id')::bigint and c.status = 'pending' and r->>'status' in ('applied', 'rejected');
  -- a new deal or a reset wipes the cards, so claims from old cards can never apply
  update bang_claims set status = 'rejected', result = '{"reason":"old card"}'::jsonb, resolved_at = now()
    where status = 'pending' and token not in (select token from bang_cards);
  return v + 1;
end $$;

revoke execute on function public.bang_claim(text, text, jsonb), public.bang_claim_status(text),
  public.bang_claims_pending(text), public.bang_save(text, int, jsonb, jsonb, jsonb, jsonb) from public;
grant execute on function public.bang_claim(text, text, jsonb), public.bang_claim_status(text),
  public.bang_claims_pending(text), public.bang_save(text, int, jsonb, jsonb, jsonb, jsonb) to anon, authenticated;
