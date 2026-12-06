-- MVP validation (collaborator, 5 Dec): an in-app feedback table, and the
-- admin's read-only numbers for the Validation view in apps/admin.
--
-- Additive only: one new table, one trigger, and new functions. Nothing
-- existing changes.
--
-- 1. public.app_feedback: "How's it going?" from the Feedback button on
--    every page of the site. The browser writes it straight to the table
--    with its own token (the only table it does), so RLS is the gate:
--    a signed-in account inserts rows for itself only, a signed-out visitor
--    inserts rows with no account. Nobody but the service role reads it.
--    A trigger limits how often one account (or, together, everyone signed
--    out) can send.
-- 2. flp_admin_* functions: the funnel, weekly cohorts, "Would you wear
--    it?" results and the in-app feedback, computed here so the admin never
--    pulls raw rows into a browser. Like every admin read they are granted
--    to the service role only; the admin server calls them after its own
--    admin check (apps/admin/src/server/handlers.ts, docs/admin.md).
--
-- Date ranges: p_from is inclusive, p_to exclusive, and null means
-- unbounded on that side.

-- ---------------------------------------------------------------------------
-- In-app feedback
-- ---------------------------------------------------------------------------

create table public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  -- Null when sent signed out. The only personal data the row holds.
  account_id uuid references auth.users (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  message text check (message is null or char_length(btrim(message)) between 1 and 1000),
  -- "Email me back": the admin may show this account's email. Needs an account.
  contact_ok boolean not null default false check (not contact_ok or account_id is not null),
  -- The page as its route pattern (/s/:slug, never the slug), as analytics reports it.
  route text not null check (route ~ '^/[A-Za-z0-9/:_-]{0,79}$'),
  -- The garment open in the studio, when there is one.
  garment text check (garment is null or garment ~ '^[a-z0-9_-]{1,40}$'),
  viewport_width integer check (viewport_width is null or viewport_width between 1 and 20000),
  viewport_height integer check (viewport_height is null or viewport_height between 1 and 20000),
  created_at timestamptz not null default now()
);

create index app_feedback_created_idx on public.app_feedback (created_at desc);
create index app_feedback_account_idx on public.app_feedback (account_id, created_at desc)
  where account_id is not null;

alter table public.app_feedback enable row level security;

revoke all on public.app_feedback from public, anon, authenticated;

-- Only the answer's own columns: id and created_at are always the server's.
grant insert (account_id, rating, message, contact_ok, route, garment, viewport_width, viewport_height)
  on public.app_feedback to anon, authenticated;
grant select, insert, delete on public.app_feedback to service_role;

create policy app_feedback_insert_own on public.app_feedback
  for insert to authenticated
  with check (account_id = (select auth.uid()));

create policy app_feedback_insert_signed_out on public.app_feedback
  for insert to anon
  with check (account_id is null and not contact_ok);

-- How many answers fit in the window. Per account for the signed in; for
-- everyone signed out together, since a visitor without an account has no
-- identity here (a flood can only stall signed-out answers, never accounts').
create function public.flp_app_feedback_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  per_account constant integer := 5;
  signed_out constant integer := 60;
  recent integer;
begin
  new.created_at := now();

  -- One count at a time per sender, so two quick sends can't both pass.
  perform pg_advisory_xact_lock(hashtext('app_feedback:' || coalesce(new.account_id::text, 'signed-out')));

  if new.account_id is not null then
    select count(*) into recent from public.app_feedback
    where account_id = new.account_id and created_at > now() - interval '1 hour';

    if recent >= per_account then
      -- PostgREST answers PTxxx with HTTP xxx.
      raise exception 'Too much feedback at once' using errcode = 'PT429';
    end if;
  else
    select count(*) into recent from public.app_feedback
    where account_id is null and created_at > now() - interval '1 hour';

    if recent >= signed_out then
      raise exception 'Too much feedback at once' using errcode = 'PT429';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.flp_app_feedback_limit() from public, anon, authenticated;

create trigger app_feedback_limit
  before insert on public.app_feedback
  for each row execute function public.flp_app_feedback_limit();

-- ---------------------------------------------------------------------------
-- Admin reads (service_role only)
-- ---------------------------------------------------------------------------

-- Product activity by account, for "came back". Saves (autosaves count:
-- they mean the person was designing), votes, Compare two picks, "Would you
-- wear it?" answers, comments and in-app feedback.
create function public.flp_admin_activity()
returns table (account_id uuid, at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select owner_id, created_at from public.design_versions
  union all select voter_id, created_at from public.publication_votes
  union all select voter_id, created_at from public.publication_comparisons
  union all select voter_id, updated_at from public.publication_feedback
  union all select author_id, created_at from public.publication_comments
  union all select account_id, created_at from public.app_feedback where account_id is not null
$$;

-- Accounts that signed up in the range, without admins (the team's own
-- testing would otherwise fill the first weeks).
create function public.flp_admin_signups(p_from timestamptz, p_to timestamptz)
returns table (account_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.created_at
  from auth.users u
  where (p_from is null or u.created_at >= p_from)
    and (p_to is null or u.created_at < p_to)
    and not exists (select 1 from public.admins a where a.user_id = u.id)
$$;

-- The funnel for accounts that signed up in the range: how many of them
-- ever reached each step. `main` steps are the funnel in order; the others
-- are context beside it. Sharing isn't in the database (PostHog has it).
create function public.flp_admin_funnel(p_from timestamptz default null, p_to timestamptz default null)
returns table (step text, label text, accounts integer, main boolean, ord integer)
language sql
stable
security definer
set search_path = ''
as $$
  with cohort as (select account_id from public.flp_admin_signups(p_from, p_to))
  select * from (values
    ('signed_up', 'Signed up',
      (select count(*)::integer from cohort), true, 1),
    ('created_design', 'Created a design',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.designs d where d.owner_id = c.account_id)), true, 2),
    ('published', 'Published a design',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.publications p
                     where p.owner_id = c.account_id and p.published_at is not null)), true, 3),
    ('received_vote', 'Got a vote from someone else',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.publications p
                     join public.publication_votes v on v.slug = p.slug
                     where p.owner_id = c.account_id and v.voter_id <> c.account_id)), true, 4),
    ('voted', 'Voted on someone else’s design',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.publication_votes v
                     join public.publications p on p.slug = v.slug
                     where v.voter_id = c.account_id and p.owner_id <> c.account_id)), false, 5),
    ('answered_wear', 'Answered “Would you wear it?”',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.publication_feedback f where f.voter_id = c.account_id)), false, 6),
    ('sent_feedback', 'Sent in-app feedback',
      (select count(*)::integer from cohort c
       where exists (select 1 from public.app_feedback f where f.account_id = c.account_id)), false, 7)
  ) as steps (step, label, accounts, main, ord)
  order by ord
$$;

-- Sign-ups by UTC week (weeks start on Monday) and what each week's
-- accounts went on to do. `returned_7d`: active again on a later UTC day,
-- at most 7 days after the sign-up day. A week is `complete` once its last
-- sign-up has had all 7 days.
create function public.flp_admin_cohorts(p_from timestamptz default null, p_to timestamptz default null)
returns table (
  week_start date,
  signups integer,
  created_design integer,
  published integer,
  returned_7d integer,
  complete boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with cohort as (
    select
      s.account_id,
      (s.created_at at time zone 'utc')::date as signup_day,
      date_trunc('week', s.created_at at time zone 'utc')::date as week_start
    from public.flp_admin_signups(p_from, p_to) s
  ),
  activity as (select account_id, (at at time zone 'utc')::date as day from public.flp_admin_activity())
  select
    c.week_start,
    count(*)::integer,
    count(*) filter (where exists (select 1 from public.designs d where d.owner_id = c.account_id))::integer,
    count(*) filter (where exists (
      select 1 from public.publications p where p.owner_id = c.account_id and p.published_at is not null
    ))::integer,
    count(*) filter (where exists (
      select 1 from activity a
      where a.account_id = c.account_id and a.day between c.signup_day + 1 and c.signup_day + 7
    ))::integer,
    c.week_start + 14 <= (now() at time zone 'utc')::date
  from cohort c
  group by c.week_start
  order by c.week_start desc
$$;

-- "Would you wear it?" per publication, for answers given in the range.
create function public.flp_admin_wear_by_design(p_from timestamptz default null, p_to timestamptz default null)
returns table (
  slug text,
  title text,
  status text,
  answers integer,
  would_wear integer,
  top_tags text[],
  notes integer,
  latest_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with answers as (
    select f.* from public.publication_feedback f
    where (p_from is null or f.updated_at >= p_from) and (p_to is null or f.updated_at < p_to)
  )
  select
    a.slug,
    p.title,
    p.status,
    count(*)::integer,
    count(*) filter (where a.would_wear)::integer,
    coalesce((
      select array_agg(t.tag order by t.n desc, t.tag)
      from (
        select tag, count(*) as n
        from answers a2, unnest(a2.tags) as tag
        where a2.slug = a.slug
        group by tag
        order by count(*) desc, tag
        limit 3
      ) t
    ), '{}'),
    count(a.note)::integer,
    max(a.updated_at)
  from answers a
  join public.publications p on p.slug = a.slug
  group by a.slug, p.title, p.status
  order by count(*) desc, max(a.updated_at) desc
$$;

-- Tag counts, split by the answer they came with: "fit" among the No
-- answers is a different finding from "fit" among the Yes answers.
create function public.flp_admin_wear_tags(p_from timestamptz default null, p_to timestamptz default null)
returns table (tag text, would_wear boolean, answers integer)
language sql
stable
security definer
set search_path = ''
as $$
  select tag, f.would_wear, count(*)::integer
  from public.publication_feedback f, unnest(f.tags) as tag
  where (p_from is null or f.updated_at >= p_from) and (p_to is null or f.updated_at < p_to)
  group by tag, f.would_wear
  order by count(*) desc, tag, f.would_wear desc
$$;

-- The newest notes left with a "Would you wear it?" answer.
create function public.flp_admin_wear_notes(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 50
)
returns table (slug text, title text, would_wear boolean, tags text[], note text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select f.slug, p.title, f.would_wear, f.tags, f.note, f.updated_at
  from public.publication_feedback f
  join public.publications p on p.slug = f.slug
  where f.note is not null
    and (p_from is null or f.updated_at >= p_from) and (p_to is null or f.updated_at < p_to)
  order by f.updated_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
$$;

-- In-app feedback, newest first. The email only when its sender ticked
-- "Email me back".
create function public.flp_admin_app_feedback(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  created_at timestamptz,
  rating smallint,
  message text,
  route text,
  garment text,
  viewport_width integer,
  viewport_height integer,
  account_id uuid,
  contact_email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    f.id, f.created_at, f.rating, f.message, f.route, f.garment,
    f.viewport_width, f.viewport_height, f.account_id,
    case when f.contact_ok then u.email::text end
  from public.app_feedback f
  left join auth.users u on u.id = f.account_id
  where (p_from is null or f.created_at >= p_from) and (p_to is null or f.created_at < p_to)
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

-- Answers per rating in the range, for the average and the spread.
create function public.flp_admin_app_feedback_ratings(p_from timestamptz default null, p_to timestamptz default null)
returns table (rating smallint, answers integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r::smallint, count(f.id)::integer
  from generate_series(1, 5) r
  left join public.app_feedback f
    on f.rating = r
    and (p_from is null or f.created_at >= p_from) and (p_to is null or f.created_at < p_to)
  group by r
  order by r
$$;

revoke all on function
  public.flp_admin_activity(),
  public.flp_admin_signups(timestamptz, timestamptz),
  public.flp_admin_funnel(timestamptz, timestamptz),
  public.flp_admin_cohorts(timestamptz, timestamptz),
  public.flp_admin_wear_by_design(timestamptz, timestamptz),
  public.flp_admin_wear_tags(timestamptz, timestamptz),
  public.flp_admin_wear_notes(timestamptz, timestamptz, integer),
  public.flp_admin_app_feedback(timestamptz, timestamptz, integer),
  public.flp_admin_app_feedback_ratings(timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.flp_admin_activity(),
  public.flp_admin_signups(timestamptz, timestamptz),
  public.flp_admin_funnel(timestamptz, timestamptz),
  public.flp_admin_cohorts(timestamptz, timestamptz),
  public.flp_admin_wear_by_design(timestamptz, timestamptz),
  public.flp_admin_wear_tags(timestamptz, timestamptz),
  public.flp_admin_wear_notes(timestamptz, timestamptz, integer),
  public.flp_admin_app_feedback(timestamptz, timestamptz, integer),
  public.flp_admin_app_feedback_ratings(timestamptz, timestamptz)
to service_role;
