-- Favourite colourway (2 Dec).
--
-- A design may offer 2 to 4 colourways (`colourways` in the canonical
-- document). On its share page a signed-in account can pick the one it likes
-- best: one pick per account per publication, changed or taken back at will.
-- The pick names a colourway id; the API checks it against the published
-- version, and counts only ids the live version still offers, so a republish
-- that keeps its colourways keeps their picks.
--
-- Picks are separate from votes: the main vote is unchanged. The owner can't
-- pick on their own design. Only the service role reads or writes rows; the
-- public sees totals through the API.

create table public.publication_colourway_picks (
  slug text not null references public.publications (slug) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  colourway_id text not null check (colourway_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  updated_at timestamptz not null default now(),
  primary key (slug, voter_id)
);

create index publication_colourway_picks_slug_idx
  on public.publication_colourway_picks (slug, colourway_id);

alter table public.publication_colourway_picks enable row level security;

revoke all on public.publication_colourway_picks from public, anon, authenticated;

-- No picking a colourway of your own design, whatever writes the row.
create function public.flp_refuse_own_colourway_pick()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.publications where slug = new.slug and owner_id = new.voter_id) then
    raise exception 'you cannot pick a colourway of your own design' using errcode = 'FL409';
  end if;

  return new;
end;
$$;

create trigger publication_colourway_picks_not_own
  before insert or update on public.publication_colourway_picks
  for each row
  execute function public.flp_refuse_own_colourway_pick();

-- Picks per colourway on one publication. Server only.
create function public.flp_colourway_pick_counts(p_slug text)
returns table (colourway_id text, picks integer)
language sql
stable
set search_path = ''
as $$
  select cp.colourway_id, count(*)::integer
  from public.publication_colourway_picks cp
  where cp.slug = p_slug
  group by cp.colourway_id
$$;

revoke all on function public.flp_colourway_pick_counts(text) from public, anon, authenticated;
grant execute on function public.flp_colourway_pick_counts(text) to service_role;
