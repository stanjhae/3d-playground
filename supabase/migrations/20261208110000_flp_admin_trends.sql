-- Trends over time for the admin's Overview (Phase 3 of the admin plan),
-- and daily snapshots of the site's KV counters so the admin can show the
-- difference since the day before, which is what docs/operations.md's
-- alert thresholds are written against. Service role only.

-- What happened on each UTC day in the range, admins left out of the
-- account counts as in the Validation view. Days with nothing are zeros.
create function public.flp_admin_daily(p_from date, p_to date)
returns table (
  day date,
  signups integer,
  designs_created integer,
  saves integer,
  publishes integer,
  votes integer,
  comments integer,
  matchup_picks integer,
  uploads integer,
  upload_bytes bigint,
  ai_calls integer,
  ai_cost_micros bigint,
  refusals integer,
  deletions integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select g::date as day
    from generate_series(p_from, least(p_to, p_from + 366), interval '1 day') g
  ),
  bounds as (
    select (p_from::timestamp at time zone 'utc') as lo, ((least(p_to, p_from + 366) + 1)::timestamp at time zone 'utc') as hi
  )
  select
    d.day,
    coalesce(su.n, 0), coalesce(dc.n, 0), coalesce(sv.n, 0), coalesce(pb.n, 0), coalesce(vt.n, 0),
    coalesce(cm.n, 0), coalesce(mp.n, 0), coalesce(up.n, 0), coalesce(up.bytes, 0),
    coalesce(ai.n, 0), coalesce(ai.cost, 0), coalesce(rf.n, 0), coalesce(dl.n, 0)
  from days d
  left join (
    select (u.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from auth.users u, bounds b
    where u.created_at >= b.lo and u.created_at < b.hi
      and not exists (select 1 from public.admins a where a.user_id = u.id)
    group by 1
  ) su using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.designs x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) dc using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.design_versions x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) sv using (day)
  left join (
    select (x.published_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.publications x, bounds b where x.published_at >= b.lo and x.published_at < b.hi group by 1
  ) pb using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.publication_votes x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) vt using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.publication_comments x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) cm using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.matchup_picks x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) mp using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n, sum(x.byte_size)::bigint as bytes
    from public.assets x, bounds b where x.status = 'ready' and x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) up using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n, sum(x.cost_micros)::bigint as cost
    from public.ai_usage x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) ai using (day)
  left join (
    select x.day, sum(x.count)::integer as n
    from public.ops_refusals x where x.day between p_from and p_to group by 1
  ) rf using (day)
  left join (
    select (x.created_at at time zone 'utc')::date as day, count(*)::integer as n
    from public.deletions x, bounds b where x.created_at >= b.lo and x.created_at < b.hi group by 1
  ) dl using (day)
  order by d.day
$$;

-- The site's KV counters (`flv:assumptions`) only grow. The admin keeps the
-- first reading of each UTC day here and shows today's totals minus the
-- latest earlier day's.
create table public.ops_counter_snapshots (
  day date primary key,
  counts jsonb not null check (jsonb_typeof(counts) = 'object' and octet_length(counts::text) <= 16384),
  taken_at timestamptz not null default now()
);

alter table public.ops_counter_snapshots enable row level security;
revoke all on public.ops_counter_snapshots from public, anon, authenticated, service_role;
grant select, insert on public.ops_counter_snapshots to service_role;

revoke all on function public.flp_admin_daily(date, date) from public, anon, authenticated;
grant execute on function public.flp_admin_daily(date, date) to service_role;
