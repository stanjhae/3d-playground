-- What the site turned away, and what was deleted (Phase 2 of the admin
-- plan). Until now a 429, a quota refusal or a deletion left no trace an
-- operator could read. Service role only; the admin app reads it.

-- ---------------------------------------------------------------------------
-- Refusals, counted per UTC day
-- ---------------------------------------------------------------------------

-- One row per day, kind, bucket and subject with a running count, so a
-- caller hammering a limit adds one row a day, not one per request.
-- `subject`: the account id, `ip:<keyed hash>` (the limiter's own hash of a
-- signed-out caller's address, which can't be reversed), or '' when not
-- known. Rows of an account go with it. Kept 90 days.
create table public.ops_refusals (
  day date not null,
  kind text not null check (kind in (
    'rate_limited', 'limiter_down', 'quota', 'ai_budget', 'ai_paused', 'ai_check_down'
  )),
  bucket text not null check (char_length(bucket) between 1 and 40),
  subject text not null default '' check (char_length(subject) <= 100),
  owner_id uuid references auth.users (id) on delete cascade,
  count integer not null default 0 check (count >= 0),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (day, kind, bucket, subject)
);

create index ops_refusals_owner_idx on public.ops_refusals (owner_id, day) where owner_id is not null;

alter table public.ops_refusals enable row level security;
revoke all on public.ops_refusals from public, anon, authenticated, service_role;
grant select on public.ops_refusals to service_role;

-- Counts one refusal. Called by the site's server after it has answered
-- 429 or 503, and never allowed to fail that answer (the caller ignores
-- errors). Now and then it also drops rows older than 90 days.
create function public.flp_record_refusal(
  p_kind text,
  p_bucket text,
  p_owner_id uuid default null,
  p_subject text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ops_refusals (day, kind, bucket, subject, owner_id, count)
  values (
    (now() at time zone 'utc')::date,
    p_kind,
    left(p_bucket, 40),
    coalesce(p_owner_id::text, left(p_subject, 100), ''),
    p_owner_id,
    1
  )
  on conflict (day, kind, bucket, subject)
  do update set count = public.ops_refusals.count + 1, last_at = now();

  if random() < 0.01 then
    delete from public.ops_refusals where day < (now() at time zone 'utc')::date - 90;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deletions
-- ---------------------------------------------------------------------------

-- One row per deleted account or design. An account row names no one
-- (owner_id is null and stays so): only how old it was and how much it
-- held. A design row keeps its owner until the owner's account goes.
create table public.deletions (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('account', 'design')),
  owner_id uuid references auth.users (id) on delete set null,
  by text not null check (by in ('self', 'operator')),
  detail jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 2048),
  created_at timestamptz not null default now(),
  check (kind = 'design' or owner_id is null)
);

create index deletions_created_idx on public.deletions (created_at desc);

alter table public.deletions enable row level security;
revoke all on public.deletions from public, anon, authenticated, service_role;
grant select, insert on public.deletions to service_role;

-- As before, and now leaves a row in `deletions`. An account's own designs
-- go by cascade when the account does, so they are counted in that
-- account's row instead.
create or replace function public.flp_delete_design(
  p_owner_id uuid,
  p_design_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was_published boolean;
  v_versions integer;
begin
  select
    exists (select 1 from public.publications p where p.design_id = d.id and p.status = 'published'),
    d.head_seq
  into v_was_published, v_versions
  from public.designs d
  where d.id = p_design_id and d.owner_id = p_owner_id;

  perform public.flp_revoke_publication(p_owner_id, p_design_id);

  update public.designs set head_seq = null where id = p_design_id;
  perform set_config('flp.allow_version_delete', 'on', true);
  delete from public.designs where id = p_design_id;
  perform set_config('flp.allow_version_delete', 'off', true);

  insert into public.deletions (kind, owner_id, by, detail)
  values ('design', p_owner_id, 'self', jsonb_build_object('wasPublished', coalesce(v_was_published, false), 'versions', coalesce(v_versions, 0)));
end;
$$;

-- What an account holds, read just before it is deleted, for its row.
create function public.flp_account_footprint(p_owner_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'accountAgeDays', (select floor(extract(epoch from now() - u.created_at) / 86400)::integer from auth.users u where u.id = p_owner_id),
    'designs', (select count(*) from public.designs d where d.owner_id = p_owner_id),
    'published', (select count(*) from public.publications p where p.owner_id = p_owner_id and p.status = 'published'),
    'votesCast', (select count(*) from public.publication_votes v where v.voter_id = p_owner_id)
  )
$$;

-- ---------------------------------------------------------------------------
-- Admin reads
-- ---------------------------------------------------------------------------

-- Refusals and deletions over UTC days, and the accounts at a quota now.
create function public.flp_admin_refusals(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select * from public.ops_refusals
    where (p_from is null or day >= (p_from at time zone 'utc')::date)
      and (p_to is null or day < (p_to at time zone 'utc')::date)
  ),
  d as (
    select * from public.deletions
    where (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
  )
  select jsonb_build_object(
    'total', (select coalesce(sum(count), 0) from r),
    'byDay', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'count', n) order by day, kind)
      from (select day, kind, sum(count) as n from r group by day, kind) x
    ), '[]'::jsonb),
    'byBucket', coalesce((
      select jsonb_agg(jsonb_build_object('kind', kind, 'bucket', bucket, 'count', n, 'subjects', subjects) order by n desc)
      from (select kind, bucket, sum(count) as n, count(distinct subject) as subjects from r group by kind, bucket) x
    ), '[]'::jsonb),
    'topAccounts', coalesce((
      select jsonb_agg(jsonb_build_object('accountId', owner_id, 'email', email, 'count', n, 'buckets', buckets) order by n desc)
      from (
        select r.owner_id, u.email::text as email, sum(r.count) as n,
          array_agg(distinct r.kind || ':' || r.bucket) as buckets
        from r join auth.users u on u.id = r.owner_id
        group by r.owner_id, u.email
        order by n desc
        limit 10
      ) x
    ), '[]'::jsonb),
    'topAddresses', coalesce((
      select jsonb_agg(jsonb_build_object('subject', subject, 'count', n, 'buckets', buckets) order by n desc)
      from (
        select left(subject, 15) as subject, sum(count) as n, array_agg(distinct bucket) as buckets
        from r where subject like 'ip:%'
        group by subject
        order by n desc
        limit 10
      ) x
    ), '[]'::jsonb),
    'atQuota', coalesce((
      select jsonb_agg(jsonb_build_object('accountId', id, 'email', email, 'designs', designs, 'storageBytes', bytes) order by bytes desc, designs desc)
      from (
        select u.id, u.email::text as email,
          (select count(*) from public.designs d where d.owner_id = u.id) as designs,
          (select coalesce(sum(byte_size), 0) from public.assets s where s.owner_id = u.id and s.status = 'ready') as bytes
        from auth.users u
      ) x
      where designs >= 20 or bytes >= 99614720
    ), '[]'::jsonb),
    'deletions', jsonb_build_object(
      'accounts', (select count(*) from d where kind = 'account'),
      'designs', (select count(*) from d where kind = 'design'),
      'recent', coalesce((
        select jsonb_agg(jsonb_build_object('kind', kind, 'by', by, 'detail', detail, 'createdAt', created_at, 'ownerId', owner_id) order by created_at desc)
        from (select * from d order by created_at desc limit 20) x
      ), '[]'::jsonb)
    )
  )
$$;

revoke all on function
  public.flp_record_refusal(text, text, uuid, text),
  public.flp_account_footprint(uuid),
  public.flp_admin_refusals(timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.flp_record_refusal(text, text, uuid, text),
  public.flp_account_footprint(uuid),
  public.flp_admin_refusals(timestamptz, timestamptz)
to service_role;
