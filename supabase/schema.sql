-- StudyBuddy database setup for Supabase. Run in the SQL Editor; safe to re-run.
-- Only the server (secret key) can use these objects: row level security is on with no
-- policies, and the public (anon / authenticated) roles have no privileges.

-- Catalog storage: the app's KeyValueStore (src/lib/server/supabaseStore.ts).
create table if not exists public.kv (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
create index if not exists kv_key_prefix_idx on public.kv (key text_pattern_ops);
alter table public.kv enable row level security;
revoke all on table public.kv from anon, authenticated;

-- Rate limiting: fixed-window request counters per (endpoint, hashed client IP).
create table if not exists public.rate_limits (
  bucket       text        not null,  -- "<endpoint>:<hashed client IP>"
  window_start timestamptz not null,
  count        integer     not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated;

-- Counts one request in the current window and reports whether it is within the limit.
-- The insert-or-increment is a single statement, so concurrent requests are all counted.
create or replace function public.rate_limit_hit(p_bucket text, p_window_seconds integer, p_limit integer)
returns table (allowed boolean, current_count integer, retry_after integer)
language plpgsql
security invoker
set search_path = public
as $$
declare
  w timestamptz;
  c integer;
begin
  if p_window_seconds is null or p_window_seconds <= 0 or p_limit is null or p_limit <= 0 then
    raise exception 'rate_limit_hit: window and limit must be positive';
  end if;
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits as r (bucket, window_start, count)
  values (p_bucket, w, 1)
  on conflict (bucket, window_start) do update set count = r.count + 1
  returning r.count into c;

  -- Occasionally drop windows that ended long ago (the longest window is one day).
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;

  return query select
    c <= p_limit,
    c,
    greatest(1, ceil(extract(epoch from (w + make_interval(secs => p_window_seconds) - now())))::integer);
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- Make the new function visible to the database API right away.
notify pgrst, 'reload schema';
