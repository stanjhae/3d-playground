-- Vote "Yours" row: count only the viewer's own votes (review of #556).
--
-- flp_own_feed (20261211120000_flp_vote_yours.sql) left-joined
-- flp_board_entries(null, p_template): an all-time tally over every vote on
-- every publication, run on each signed-in first page of the feed, to describe
-- at most 24 of the viewer's own designs. SECURITY DEFINER functions are not
-- inlined, so nothing was pushed down into it.
--
-- Replaced in place with the same signature, columns, rows and values. The
-- viewer's 24 newest designs are picked first; each one's counted and held
-- votes are then counted from publication_votes by its primary key (slug,
-- voter_id), by the same rules as flp_board_entries. A design gets them only
-- when flp_board_entries would list it (published, titled, of the template
-- asked, all three pictures ready); otherwise 0, as before.
--
-- Applied to beta by hand (`supabase db push`): merging does not apply it.

create or replace function public.flp_own_feed(p_viewer_id uuid, p_template text default null)
returns table (
  slug text,
  title text,
  display_name text,
  version_seq integer,
  published_at timestamptz,
  template_id text,
  template_version text,
  vote_count integer,
  pending_count integer,
  owner_handle text,
  listed boolean,
  ready boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with own as (
    select
      p.slug,
      p.owner_id,
      coalesce(p.title, d.title) as title,
      p.display_name,
      p.version_seq,
      p.published_at,
      v.content -> 'template' ->> 'id' as template_id,
      v.content -> 'template' ->> 'version' as template_version,
      case when pr.profile_public then pr.handle end as owner_handle,
      p.status = 'published' as listed,
      (
        select count(*)
        from public.render_artifacts r
        where r.design_id = p.design_id
          and r.version_seq = p.version_seq
          and r.status = 'ready'
          and r.kind in ('view_front', 'view_three_quarter', 'view_back')
      ) = 3 as ready,
      -- flp_board_entries' own filter, less the ready check (above).
      p.status = 'published'
        and p.title is not null
        and (p_template is null or coalesce(p.template_id, 'tee-crew-short') = p_template) as on_board
    from public.publications p
    join public.design_versions v
      on v.design_id = p.design_id and v.seq = p.version_seq
    join public.designs d on d.id = p.design_id
    left join public.profiles pr on pr.owner_id = p.owner_id
    where p_viewer_id is not null
      and p.owner_id = p_viewer_id
      and p.status in ('published', 'unlisted')
      and (p_template is null or coalesce(v.content -> 'template' ->> 'id', 'tee-crew-short') = p_template)
    order by p.published_at desc, p.slug
    limit 24
  )
  select
    o.slug,
    o.title,
    o.display_name,
    o.version_seq,
    o.published_at,
    o.template_id,
    o.template_version,
    coalesce(tally.counted, 0)::integer,
    coalesce(tally.held, 0)::integer,
    o.owner_handle,
    o.listed,
    o.ready
  from own o
  -- Its counted and held votes, as flp_board_entries counts them, once it
  -- is listed.
  left join lateral (
    select
      count(*) filter (
        where coalesce(u.created_at, '-infinity') <= now() - (select min_account_age from public.vote_rules)
      ) as counted,
      count(*) filter (
        where coalesce(u.created_at, '-infinity') > now() - (select min_account_age from public.vote_rules)
      ) as held
    from public.publication_votes pv
    join auth.users u on u.id = pv.voter_id
    where pv.slug = o.slug
      and pv.voter_id <> o.owner_id
  ) tally on o.on_board and o.ready
  order by o.published_at desc, o.slug;
$$;

revoke all on function public.flp_own_feed(uuid, text) from public, anon, authenticated;
grant execute on function public.flp_own_feed(uuid, text) to service_role;
