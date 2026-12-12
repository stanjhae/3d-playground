-- Vote: a "Yours" row (client clip 15, 11 Dec). The feed leaves the
-- viewer's own designs out, so they can't vote on them, and a published
-- design seemed to vanish. This lists the viewer's own live designs on its
-- own, with whether each is in Vote yet and why not: link-only, or its
-- pictures not all made. flp_vote_feed is unchanged.
--
-- Applied to beta by hand (`supabase db push`): merging does not apply it.

create function public.flp_own_feed(p_viewer_id uuid, p_template text default null)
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
  select
    p.slug,
    coalesce(p.title, d.title),
    p.display_name,
    p.version_seq,
    p.published_at,
    v.content -> 'template' ->> 'id',
    v.content -> 'template' ->> 'version',
    coalesce(b.vote_count, 0)::integer,
    coalesce(b.pending_count, 0)::integer,
    case when pr.profile_public then pr.handle end,
    p.status = 'published',
    (
      select count(*)
      from public.render_artifacts r
      where r.design_id = p.design_id
        and r.version_seq = p.version_seq
        and r.status = 'ready'
        and r.kind in ('view_front', 'view_three_quarter', 'view_back')
    ) = 3
  from public.publications p
  join public.design_versions v
    on v.design_id = p.design_id and v.seq = p.version_seq
  join public.designs d on d.id = p.design_id
  left join public.profiles pr on pr.owner_id = p.owner_id
  -- Its counted and held votes, as the feed counts them, once it is listed.
  left join public.flp_board_entries(null, p_template) b on b.slug = p.slug
  where p_viewer_id is not null
    and p.owner_id = p_viewer_id
    and p.status in ('published', 'unlisted')
    and (p_template is null or coalesce(v.content -> 'template' ->> 'id', 'tee-crew-short') = p_template)
  order by p.published_at desc, p.slug
  limit 24;
$$;

revoke all on function public.flp_own_feed(uuid, text) from public, anon, authenticated;
grant execute on function public.flp_own_feed(uuid, text) to service_role;
