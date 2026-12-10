-- Each design's counted head-to-head record for a board window, so a
-- Ranking card can say what its place rests on ("won 3 of 4 matchups").
-- The same picks `flp_board_ranked` scores: accounts at least
-- `min_account_age` old, inside the window. One aggregate read instead of
-- paging every pick and looking up each picker's age from the API.
-- Additive: the site falls back to votes only while this is missing.
create function public.flp_board_records(p_window text default 'all')
returns table (slug text, won integer, lost integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
begin
  if coalesce(p_window, 'all') not in ('week', 'month', 'all') then
    raise exception 'window must be week, month or all' using errcode = 'FL422';
  end if;

  v_since := case coalesce(p_window, 'all')
    when 'week' then now() - interval '7 days'
    when 'month' then now() - interval '30 days'
    when 'all' then null
  end;

  return query
  with counted_picks as (
    select c.slug_low, c.slug_high, c.chosen_slug
    from public.publication_comparisons c
    join auth.users u on u.id = c.voter_id
    where coalesce(u.created_at, '-infinity') <= now() - (select min_account_age from public.vote_rules)
      and (v_since is null or c.created_at >= v_since)
  ),
  sides as (
    select cp.slug_low as slug, cp.chosen_slug from counted_picks cp
    union all
    select cp.slug_high, cp.chosen_slug from counted_picks cp
  )
  select
    s.slug,
    (count(*) filter (where s.slug = s.chosen_slug))::integer,
    (count(*) filter (where s.slug <> s.chosen_slug))::integer
  from sides s
  group by s.slug;
end;
$$;

revoke all on function public.flp_board_records(text) from public, anon, authenticated;
grant execute on function public.flp_board_records(text) to service_role;
