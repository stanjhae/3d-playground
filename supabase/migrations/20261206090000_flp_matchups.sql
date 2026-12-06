-- This or that (collaborator feedback, 5 Dec, point 11).
--
-- A matchup is two live designs put head to head by a signed-in account,
-- under a short link of its own (`/m/<slug>`). Anyone can open it; a
-- signed-in account picks one side, once. Results are counted here and
-- shown by the API only after the viewer picked, so the counts can't sway
-- the pick.
--
-- Additive only. Separate from votes and from Compare two
-- (`publication_comparisons`): a matchup pick doesn't move the board. That
-- keeps a link that goes viral in one place from reordering the ranking,
-- and lets a pick count at once, without the day-old-account rule votes
-- have (docs/abuse.md); one pick per account per matchup still holds.
--
-- Designs are named by publication slug, as everywhere public. A
-- publication row outlives unpublishing (it becomes `revoked`) and deleting
-- the design (a tombstone keeps the slug), so a matchup whose design went
-- away still opens and says so. Only deleting the owner's account removes
-- the publication row, and the matchup with it.
--
-- Only the service role reads or writes these tables; the API calls the
-- functions below with the account it verified.

create table public.matchups (
  slug text primary key check (slug ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{8}$'),
  slug_a text not null references public.publications (slug) on delete cascade,
  slug_b text not null references public.publications (slug) on delete cascade,
  creator_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- The link-preview card the creator's browser drew, and the published
  -- versions it shows. The page uses it only while both are still live.
  -- Only the exact bytes checked at upload are served (`card_sha256`).
  card_path text,
  card_sha256 text check (card_sha256 ~ '^[0-9a-f]{64}$'),
  card_seq_a integer,
  card_seq_b integer,
  check (slug_a <> slug_b),
  check (
    (card_path is null) = (card_sha256 is null)
    and (card_path is null) = (card_seq_a is null)
    and (card_path is null) = (card_seq_b is null)
  )
);

-- The same two designs from the same account give back the same link.
create unique index matchups_creator_pair_idx
  on public.matchups (creator_id, least(slug_a, slug_b), greatest(slug_a, slug_b));
create index matchups_slug_a_idx on public.matchups (slug_a);
create index matchups_slug_b_idx on public.matchups (slug_b);

create table public.matchup_picks (
  matchup_slug text not null references public.matchups (slug) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  chosen_slug text not null,
  created_at timestamptz not null default now(),
  primary key (matchup_slug, voter_id)
);

create index matchup_picks_count_idx on public.matchup_picks (matchup_slug, chosen_slug);

alter table public.matchups enable row level security;
alter table public.matchup_picks enable row level security;

revoke all on public.matchups from public, anon, authenticated;
revoke all on public.matchup_picks from public, anon, authenticated;

-- A pick names one of its matchup's two designs and never the picker's
-- own, whatever writes the row.
create function public.flp_check_matchup_pick()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_matchup public.matchups;
begin
  select * into v_matchup from public.matchups where slug = new.matchup_slug;

  if not found then
    raise exception 'matchup not found' using errcode = 'FL404';
  end if;

  if new.chosen_slug is distinct from v_matchup.slug_a and new.chosen_slug is distinct from v_matchup.slug_b then
    raise exception 'pick one of the two designs' using errcode = 'FL422';
  end if;

  if exists (select 1 from public.publications where slug = new.chosen_slug and owner_id = new.voter_id) then
    raise exception 'you cannot pick your own design' using errcode = 'FL409';
  end if;

  return new;
end;
$$;

create trigger matchup_picks_valid
  before insert or update on public.matchup_picks
  for each row
  execute function public.flp_check_matchup_pick();

-- A new short slug: 8 characters without the look-alikes (no i, l, o, 0, 1).
create function public.flp_new_matchup_slug()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_bytes bytea;
  v_slug text;
begin
  for attempt in 1..20 loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_slug := '';
    for i in 0..7 loop
      v_slug := v_slug || substr(v_alphabet, 1 + get_byte(v_bytes, i) % 31, 1);
    end loop;

    if not exists (select 1 from public.matchups where slug = v_slug) then
      return v_slug;
    end if;
  end loop;

  raise exception 'could not find a free slug' using errcode = 'FL409';
end;
$$;

-- Creates the matchup, or returns the one this account already made for
-- the same two designs (in either order). Both must be live now.
create function public.flp_create_matchup(p_creator_id uuid, p_slug_a text, p_slug_b text)
returns public.matchups
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_matchup public.matchups;
begin
  if p_creator_id is null then
    raise exception 'sign in required' using errcode = 'FL401';
  end if;

  if p_slug_a is null or p_slug_b is null or p_slug_a = p_slug_b then
    raise exception 'choose two different designs' using errcode = 'FL422';
  end if;

  if (
    select count(*) from public.publications
    where slug in (p_slug_a, p_slug_b) and status = 'published'
  ) <> 2 then
    raise exception 'both designs must be published' using errcode = 'FL404';
  end if;

  select * into v_matchup from public.matchups m
  where m.creator_id = p_creator_id
    and least(m.slug_a, m.slug_b) = least(p_slug_a, p_slug_b)
    and greatest(m.slug_a, m.slug_b) = greatest(p_slug_a, p_slug_b);

  if found then
    return v_matchup;
  end if;

  insert into public.matchups (slug, slug_a, slug_b, creator_id)
  values (public.flp_new_matchup_slug(), p_slug_a, p_slug_b, p_creator_id)
  on conflict do nothing
  returning * into v_matchup;

  -- Two requests at once for the same pair: the other one won.
  if v_matchup.slug is null then
    select * into v_matchup from public.matchups m
    where m.creator_id = p_creator_id
      and least(m.slug_a, m.slug_b) = least(p_slug_a, p_slug_b)
      and greatest(m.slug_a, m.slug_b) = greatest(p_slug_a, p_slug_b);
  end if;

  return v_matchup;
end;
$$;

-- One matchup as a viewer sees it: its designs, whether each is live and
-- the viewer's own, the counts and the viewer's pick (null signed out).
-- The API decides whether to show the counts.
create function public.flp_matchup_state(p_slug text, p_viewer_id uuid default null)
returns table (
  slug text,
  slug_a text,
  slug_b text,
  created_at timestamptz,
  live_a boolean,
  live_b boolean,
  own_a boolean,
  own_b boolean,
  picks_a integer,
  picks_b integer,
  picked text,
  card_path text,
  card_sha256 text,
  card_seq_a integer,
  card_seq_b integer,
  seq_a integer,
  seq_b integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.slug,
    m.slug_a,
    m.slug_b,
    m.created_at,
    coalesce(pa.status = 'published', false),
    coalesce(pb.status = 'published', false),
    p_viewer_id is not null and pa.owner_id = p_viewer_id,
    p_viewer_id is not null and pb.owner_id = p_viewer_id,
    (select count(*)::integer from public.matchup_picks k where k.matchup_slug = m.slug and k.chosen_slug = m.slug_a),
    (select count(*)::integer from public.matchup_picks k where k.matchup_slug = m.slug and k.chosen_slug = m.slug_b),
    (select k.chosen_slug from public.matchup_picks k where k.matchup_slug = m.slug and k.voter_id = p_viewer_id),
    m.card_path,
    m.card_sha256,
    m.card_seq_a,
    m.card_seq_b,
    pa.version_seq,
    pb.version_seq
  from public.matchups m
  left join public.publications pa on pa.slug = m.slug_a
  left join public.publications pb on pb.slug = m.slug_b
  where m.slug = p_slug
$$;

-- Records the viewer's pick, once: a second pick (either side) changes
-- nothing. Only while both designs are live. Returns the state after.
create function public.flp_pick_matchup(p_voter_id uuid, p_slug text, p_chosen_slug text)
returns table (
  slug text,
  slug_a text,
  slug_b text,
  created_at timestamptz,
  live_a boolean,
  live_b boolean,
  own_a boolean,
  own_b boolean,
  picks_a integer,
  picks_b integer,
  picked text,
  card_path text,
  card_sha256 text,
  card_seq_a integer,
  card_seq_b integer,
  seq_a integer,
  seq_b integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_matchup public.matchups;
begin
  if p_voter_id is null then
    raise exception 'sign in required' using errcode = 'FL401';
  end if;

  select * into v_matchup from public.matchups m where m.slug = p_slug;

  if not found then
    raise exception 'matchup not found' using errcode = 'FL404';
  end if;

  if (
    select count(*) from public.publications p
    where p.slug in (v_matchup.slug_a, v_matchup.slug_b) and p.status = 'published'
  ) <> 2 then
    raise exception 'this matchup has ended' using errcode = 'FL410';
  end if;

  insert into public.matchup_picks (matchup_slug, voter_id, chosen_slug)
  values (p_slug, p_voter_id, p_chosen_slug)
  on conflict (matchup_slug, voter_id) do nothing;

  return query select * from public.flp_matchup_state(p_slug, p_voter_id);
end;
$$;

revoke all on function public.flp_check_matchup_pick() from public, anon, authenticated;
revoke all on function public.flp_new_matchup_slug() from public, anon, authenticated;
revoke all on function public.flp_create_matchup(uuid, text, text) from public, anon, authenticated;
revoke all on function public.flp_matchup_state(text, uuid) from public, anon, authenticated;
revoke all on function public.flp_pick_matchup(uuid, text, text) from public, anon, authenticated;

grant execute on function public.flp_new_matchup_slug() to service_role;
grant execute on function public.flp_create_matchup(uuid, text, text) to service_role;
grant execute on function public.flp_matchup_state(text, uuid) to service_role;
grant execute on function public.flp_pick_matchup(uuid, text, text) to service_role;
