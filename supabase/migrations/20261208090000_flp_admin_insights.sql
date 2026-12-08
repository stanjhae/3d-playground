-- Admin insights (Phase 1 of the admin plan): a record of what admins do,
-- who withdrew a publication, AI spend, paged account search and one
-- account's full picture. Everything here is service role only: the admin
-- app's server (apps/admin) reads it after its own admin check.

-- ---------------------------------------------------------------------------
-- What admins did
-- ---------------------------------------------------------------------------

-- One row per admin action or export. Append-only: the service role may
-- read and add rows, nobody may change or remove them. Rows outlive the
-- admin's account (admin_id becomes null, the email stays).
create table public.admin_actions (
  id bigint generated always as identity primary key,
  admin_id uuid references auth.users (id) on delete set null,
  admin_email text check (admin_email is null or char_length(admin_email) between 1 and 320),
  action text not null check (action in (
    'unpublish', 'report_dismiss', 'report_action', 'report_hide', 'hold_clear', 'export'
  )),
  target_type text not null check (target_type in ('design', 'report', 'publication', 'export')),
  target_id text check (target_id is null or char_length(target_id) between 1 and 200),
  detail jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 4096),
  created_at timestamptz not null default now()
);

create index admin_actions_created_idx on public.admin_actions (created_at desc);
create index admin_actions_target_idx on public.admin_actions (target_id);
create index admin_actions_owner_idx on public.admin_actions ((detail ->> 'ownerId'));

alter table public.admin_actions enable row level security;

revoke all on public.admin_actions from public, anon, authenticated, service_role;
grant select, insert on public.admin_actions to service_role;

-- ---------------------------------------------------------------------------
-- Who withdrew a publication
-- ---------------------------------------------------------------------------

-- Null: the owner withdrew it (or it is live). Otherwise the operator, as
-- `admin: <email>`. Publishing again clears it.
alter table public.publications
  add column revoked_by text
    check (revoked_by is null or char_length(btrim(revoked_by)) between 1 and 80);

create function public.flp_clear_revoked_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revoked_by := null;
  return new;
end;
$$;

create trigger publications_clear_revoked_by
  before update on public.publications
  for each row
  when (new.status = 'published')
  execute function public.flp_clear_revoked_by();

-- Withdraws a design's publication for an operator, as the owner could, and
-- names the operator. The owner may publish again.
create function public.flp_revoke_publication_operator(p_design_id uuid, p_operator text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if p_operator is null or char_length(btrim(p_operator)) not between 1 and 80 then
    raise exception 'An operator name is needed' using errcode = 'FL422';
  end if;

  select owner_id into v_owner from public.designs where id = p_design_id;

  if v_owner is null then
    raise exception 'No design has that id' using errcode = 'FL404';
  end if;

  if not exists (select 1 from public.publications where design_id = p_design_id and status = 'published') then
    raise exception 'That design is not published' using errcode = 'FL409';
  end if;

  perform public.flp_revoke_publication(v_owner, p_design_id);

  update public.publications
  set revoked_by = btrim(p_operator)
  where design_id = p_design_id and status = 'revoked';
end;
$$;

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------

-- Accounts, newest first, whose email, name, handle or id matches `p_query`,
-- one page at a time. `total` is the number of matches on every row.
create function public.flp_admin_users(
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  display_name text,
  handle text,
  designs integer,
  total integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with needle as (
    select
      lower(btrim(coalesce(p_query, ''))) as raw,
      '%' || replace(replace(replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  )
  select
    u.id,
    u.email::text,
    u.created_at,
    u.last_sign_in_at,
    p.display_name,
    p.handle::text,
    (select count(*)::integer from public.designs d where d.owner_id = u.id),
    (count(*) over ())::integer
  from auth.users u
  left join public.profiles p on p.owner_id = u.id
  cross join needle n
  where n.raw = ''
    or u.id::text = n.raw
    or lower(u.email) like n.pattern
    or lower(coalesce(p.display_name, '')) like n.pattern
    or lower(coalesce(p.handle::text, '')) like n.pattern
  order by u.created_at desc, u.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Emails for a set of accounts, in one read.
create function public.flp_admin_emails(p_ids uuid[])
returns table (id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text from auth.users u where u.id = any (p_ids)
$$;

-- Everything about one account an operator needs in one place. Null when
-- there is no such account.
create function public.flp_admin_user_detail(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'account', jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'createdAt', u.created_at,
      'lastSignInAt', u.last_sign_in_at,
      'displayName', p.display_name,
      'handle', p.handle,
      'termsVersion', p.terms_version,
      'termsAcceptedAt', p.terms_accepted_at,
      'admin', exists (select 1 from public.admins a where a.user_id = u.id)
    ),
    'usage', jsonb_build_object(
      'designs', (select count(*) from public.designs d where d.owner_id = u.id),
      'designCap', 20,
      'storageBytes', (select coalesce(sum(byte_size), 0) from public.assets s where s.owner_id = u.id and s.status = 'ready'),
      'storageCap', 104857600,
      'published', (select count(*) from public.publications pb where pb.owner_id = u.id and pb.status = 'published'),
      'votesCast', (select count(*) from public.publication_votes v where v.voter_id = u.id),
      'votesReceived', (
        select count(*) from public.publication_votes v
        join public.publications pb on pb.slug = v.slug
        where pb.owner_id = u.id and v.voter_id <> u.id
      ),
      'comments', (select count(*) from public.publication_comments c where c.author_id = u.id),
      'aiCalls', (select count(*) from public.ai_usage ai where ai.owner_id = u.id),
      'aiRefused', (select count(*) from public.ai_usage ai where ai.owner_id = u.id and ai.outcome = 'refused'),
      'aiCostMicros', (select coalesce(sum(cost_micros), 0) from public.ai_usage ai where ai.owner_id = u.id)
    ),
    'designs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'title', x.title, 'visibility', x.visibility, 'updatedAt', x.updated_at,
        'slug', x.slug, 'status', x.status, 'revokedBy', x.revoked_by
      ) order by x.updated_at desc)
      from (
        select d.id, d.title, d.visibility, d.updated_at, pb.slug, pb.status, pb.revoked_by
        from public.designs d
        left join public.publications pb on pb.design_id = d.id
        where d.owner_id = u.id
        order by d.updated_at desc
        limit 20
      ) x
    ), '[]'::jsonb),
    'reportsFiled', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'slug', r.slug, 'reason', r.reason, 'status', r.status, 'createdAt', r.created_at
      ) order by r.created_at desc)
      from (
        select * from public.publication_reports r where r.reporter_id = u.id order by r.created_at desc limit 20
      ) r
    ), '[]'::jsonb),
    'reportsReceived', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'slug', r.slug, 'reason', r.reason, 'status', r.status, 'createdAt', r.created_at,
        'resolvedBy', r.resolved_by
      ) order by r.created_at desc)
      from (
        select r.* from public.publication_reports r
        join public.publications pb on pb.slug = r.slug
        where pb.owner_id = u.id
        order by r.created_at desc
        limit 20
      ) r
    ), '[]'::jsonb),
    'voteFlags', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', va.slug, 'flag', va.flag, 'detail', va.detail, 'createdAt', va.created_at
      ) order by va.created_at desc)
      from (
        select * from public.vote_audit va where va.voter_id = u.id order by va.created_at desc limit 20
      ) va
    ), '[]'::jsonb),
    'adminActions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aa.id, 'adminEmail', aa.admin_email, 'action', aa.action, 'targetType', aa.target_type,
        'targetId', aa.target_id, 'detail', aa.detail, 'createdAt', aa.created_at
      ) order by aa.created_at desc)
      from (
        select * from public.admin_actions aa
        where aa.detail ->> 'ownerId' = u.id::text
        order by aa.created_at desc
        limit 20
      ) aa
    ), '[]'::jsonb)
  )
  from auth.users u
  left join public.profiles p on p.owner_id = u.id
  where u.id = p_user_id
$$;

-- ---------------------------------------------------------------------------
-- AI spend
-- ---------------------------------------------------------------------------

-- AI assist calls in the range: totals, by UTC day, by model, the ten
-- accounts that cost most, and this calendar month's spend (for the budget).
create function public.flp_admin_ai_usage(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select * from public.ai_usage
    where (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'calls', count(*),
        'costMicros', coalesce(sum(cost_micros), 0),
        'inputTokens', coalesce(sum(input_tokens), 0),
        'outputTokens', coalesce(sum(output_tokens), 0),
        'answered', count(*) filter (where outcome = 'answered'),
        'refused', count(*) filter (where outcome = 'refused'),
        'failed', count(*) filter (where outcome = 'failed'),
        'accounts', count(distinct owner_id)
      )
      from r
    ),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'calls', calls, 'costMicros', cost) order by day)
      from (
        select (created_at at time zone 'utc')::date as day, count(*) as calls, sum(cost_micros) as cost
        from r group by 1
      ) d
    ), '[]'::jsonb),
    'models', coalesce((
      select jsonb_agg(jsonb_build_object(
        'model', model, 'calls', calls, 'inputTokens', input_tokens, 'outputTokens', output_tokens, 'costMicros', cost
      ) order by cost desc)
      from (
        select model, count(*) as calls, sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens,
          sum(cost_micros) as cost
        from r group by model
      ) m
    ), '[]'::jsonb),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object(
        'accountId', owner_id, 'email', email, 'calls', calls, 'refused', refused, 'costMicros', cost
      ) order by cost desc, calls desc)
      from (
        select a.owner_id, u.email::text as email, count(*) as calls,
          count(*) filter (where a.outcome = 'refused') as refused, sum(a.cost_micros) as cost
        from r a
        left join auth.users u on u.id = a.owner_id
        group by a.owner_id, u.email
        order by cost desc, calls desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'monthMicros', public.flp_ai_month_spend()
  )
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  public.flp_clear_revoked_by(),
  public.flp_revoke_publication_operator(uuid, text),
  public.flp_admin_users(text, integer, integer),
  public.flp_admin_emails(uuid[]),
  public.flp_admin_user_detail(uuid),
  public.flp_admin_ai_usage(timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.flp_revoke_publication_operator(uuid, text),
  public.flp_admin_users(text, integer, integer),
  public.flp_admin_emails(uuid[]),
  public.flp_admin_user_detail(uuid),
  public.flp_admin_ai_usage(timestamptz, timestamptz)
to service_role;
