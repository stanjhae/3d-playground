-- Head-to-head picks follow the same rules as votes on the board.
--
-- 20261128100000 counted every pick, from any account and from all time:
--   * a pick from a brand-new account moved the board at once, while that
--     account's vote would not count for a day (docs/abuse.md);
--   * This week and This month chose which designs show, but ranked them
--     by picks from all time.
--
-- Now a pick counts only once its account is `min_account_age` old, the
-- rule flp_counted_votes and flp_board_entries use for votes. A younger
-- account's pick is kept and starts counting by itself, as its vote does.
-- In a window, only picks made since the window opened count.
--
-- The score, (wins + 2) / (wins + losses + 4), the order (score, then
-- counted votes) and the ties are unchanged. The signature is unchanged, so
-- the function is replaced in place and keeps its grants.

create or replace function public.flp_board_ranked(
  p_window text default 'all',
  p_template text default null,
  p_limit integer default 200
)
returns table (
  slug text,
  title text,
  display_name text,
  version_seq integer,
  published_at timestamptz,
  template_id text,
  template_version text,
  vote_count integer,
  rank integer,
  owner_handle text,
  pending_count integer,
  tied boolean
)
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
    -- The vote rule: the account is at least `min_account_age` old. Auth
    -- always sets created_at; a row without one is treated as old.
    select c.slug_low, c.slug_high, c.chosen_slug
    from public.publication_comparisons c
    join auth.users u on u.id = c.voter_id
    where coalesce(u.created_at, '-infinity') <= now() - (select min_account_age from public.vote_rules)
      and (v_since is null or c.created_at >= v_since)
  ),
  scored as (
    select
      b.*,
      (coalesce(w.wins, 0) + 2)::numeric
        / (coalesce(w.wins, 0) + coalesce(l.losses, 0) + 4) as score
    from public.flp_board_entries(v_since, p_template) b
    left join (
      select cp.chosen_slug as slug, count(*)::integer as wins
      from counted_picks cp
      group by cp.chosen_slug
    ) w on w.slug = b.slug
    left join (
      select side.slug, count(*)::integer as losses
      from (
        select cp.slug_low as slug, cp.chosen_slug from counted_picks cp
        union all
        select cp.slug_high, cp.chosen_slug from counted_picks cp
      ) side
      where side.slug <> side.chosen_slug
      group by side.slug
    ) l on l.slug = b.slug
  )
  select
    s.slug, s.title, s.display_name, s.version_seq, s.published_at,
    s.template_id, s.template_version, s.vote_count,
    (rank() over (order by s.score desc, s.vote_count desc))::integer,
    s.owner_handle,
    s.pending_count,
    (count(*) over (partition by s.score, s.vote_count)) > 1
  from scored s
  order by s.score desc, s.vote_count desc, s.published_at desc, s.slug
  limit least(greatest(coalesce(p_limit, 200), 0), 200);
end;
$$;

revoke all on function public.flp_board_ranked(text, text, integer) from public, anon, authenticated;
grant execute on function public.flp_board_ranked(text, text, integer) to service_role;
