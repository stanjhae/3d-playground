-- The admin's 360° view: one search over everything, one design in full,
-- every comment, a feed of what is happening across the site, matchups,
-- what storage holds, one account's activity, and the actions an operator
-- was missing (hold a design without a report, hide or restore a comment
-- without a report). Additive and service role only: the admin app's
-- server (apps/admin) reads it after its own admin check.

-- ---------------------------------------------------------------------------
-- The admin log takes the new actions
-- ---------------------------------------------------------------------------

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in (
  'unpublish', 'report_dismiss', 'report_action', 'report_hide', 'hold_clear', 'export',
  'hold', 'comment_hide', 'comment_unhide'
));

alter table public.admin_actions drop constraint admin_actions_target_type_check;
alter table public.admin_actions add constraint admin_actions_target_type_check
  check (target_type in ('design', 'report', 'publication', 'export', 'comment'));

-- ---------------------------------------------------------------------------
-- Indexes: newest-first reads for the feed and the daily trends, and the
-- per-account and per-design lookups the detail views make.
-- ---------------------------------------------------------------------------

create index if not exists designs_created_idx on public.designs (created_at desc);
create index if not exists designs_updated_idx on public.designs (updated_at desc);
create index if not exists design_versions_created_idx on public.design_versions (created_at desc);
create index if not exists publications_published_idx on public.publications (published_at desc) where published_at is not null;
create index if not exists publications_revoked_idx on public.publications (revoked_at desc) where revoked_at is not null;
create index if not exists publication_votes_created_idx on public.publication_votes (created_at desc);
create index if not exists publication_comments_created_idx on public.publication_comments (created_at desc);
create index if not exists publication_reports_slug_idx on public.publication_reports (slug, created_at desc);
create index if not exists publication_reports_reporter_idx on public.publication_reports (reporter_id, created_at desc);
create index if not exists publication_reports_created_idx on public.publication_reports (created_at desc);
create index if not exists vote_audit_voter_idx on public.vote_audit (voter_id, created_at desc);
create index if not exists matchups_created_idx on public.matchups (created_at desc);
create index if not exists matchup_picks_created_idx on public.matchup_picks (created_at desc);
create index if not exists matchup_picks_voter_idx on public.matchup_picks (voter_id);
create index if not exists follows_created_idx on public.follows (created_at desc);
create index if not exists assets_created_idx on public.assets (created_at desc);

-- ---------------------------------------------------------------------------
-- Comments: restore one an operator hid
-- ---------------------------------------------------------------------------

-- Undoes an operator's hide. A comment its author or the design's owner
-- took down stays down (FL409): that was their call, not an operator's.
create function public.flp_unhide_comment_operator(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hidden_by text;
begin
  select hidden_by into v_hidden_by from public.publication_comments where id = p_comment_id for update;

  if not found then
    raise exception 'comment not found' using errcode = 'FL404';
  end if;

  if v_hidden_by is null then
    return;
  end if;

  if v_hidden_by not like 'operator: %' then
    raise exception 'its author or the design''s owner took it down' using errcode = 'FL409';
  end if;

  update public.publication_comments set hidden_at = null, hidden_by = null where id = p_comment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- One search over everything
-- ---------------------------------------------------------------------------

-- Accounts (email, name, handle, id), designs (title, id), publications
-- (link, title), comments (text, id), matchups (link) and reports (id) that
-- match, at most `p_limit` of each. An exact id or link comes first.
create function public.flp_admin_search(p_query text, p_limit integer default 8)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with n as (
    select
      lower(btrim(coalesce(p_query, ''))) as raw,
      '%' || replace(replace(replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
      least(greatest(coalesce(p_limit, 8), 1), 50) as lim
  )
  select case when n.raw = '' then jsonb_build_object(
    'users', '[]'::jsonb, 'designs', '[]'::jsonb, 'publications', '[]'::jsonb,
    'comments', '[]'::jsonb, 'matchups', '[]'::jsonb, 'reports', '[]'::jsonb
  ) else jsonb_build_object(
    'users', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.exact desc, x."createdAt" desc)
      from (
        select u.id, u.email::text as email, p.display_name as "displayName", p.handle::text as handle,
          u.created_at as "createdAt", coalesce(u.id::text = n.raw or lower(u.email) = n.raw or p.handle = n.raw, false) as exact
        from auth.users u
        left join public.profiles p on p.owner_id = u.id
        where u.id::text = n.raw
          or lower(u.email) like n.pattern
          or lower(coalesce(p.display_name, '')) like n.pattern
          or lower(coalesce(p.handle::text, '')) like n.pattern
        order by 6 desc, u.created_at desc
        limit n.lim
      ) x
    ), '[]'::jsonb),
    'designs', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.exact desc, x."updatedAt" desc)
      from (
        select d.id, d.title, d.visibility, d.owner_id as "ownerId", u.email::text as "ownerEmail",
          d.updated_at as "updatedAt", d.id::text = n.raw as exact
        from public.designs d
        left join auth.users u on u.id = d.owner_id
        where d.id::text = n.raw or lower(d.title) like n.pattern
        order by 7 desc, d.updated_at desc
        limit n.lim
      ) x
    ), '[]'::jsonb),
    'publications', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.exact desc, x."updatedAt" desc)
      from (
        select pb.slug, pb.title, pb.status, pb.design_id as "designId", pb.owner_id as "ownerId",
          u.email::text as "ownerEmail", pb.updated_at as "updatedAt", pb.slug = n.raw as exact
        from public.publications pb
        left join auth.users u on u.id = pb.owner_id
        where pb.slug = n.raw or pb.slug like n.pattern or lower(coalesce(pb.title, '')) like n.pattern
        order by 8 desc, pb.updated_at desc
        limit n.lim
      ) x
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(to_jsonb(x) order by x."createdAt" desc)
      from (
        select c.id, c.slug, c.body, c.author_id as "authorId", u.email::text as "authorEmail",
          c.created_at as "createdAt", c.hidden_at is not null as hidden, pb.design_id as "designId"
        from public.publication_comments c
        left join auth.users u on u.id = c.author_id
        left join public.publications pb on pb.slug = c.slug
        where c.id::text = n.raw or lower(c.body) like n.pattern
        order by c.created_at desc
        limit n.lim
      ) x
    ), '[]'::jsonb),
    'matchups', coalesce((
      select jsonb_agg(to_jsonb(x) order by x."createdAt" desc)
      from (
        select m.slug, m.slug_a as "slugA", m.slug_b as "slugB", m.creator_id as "creatorId", m.created_at as "createdAt"
        from public.matchups m
        where m.slug = n.raw or m.slug_a = n.raw or m.slug_b = n.raw
        order by m.created_at desc
        limit n.lim
      ) x
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(to_jsonb(x))
      from (
        select r.id, r.slug, r.reason, r.status, r.created_at as "createdAt", pb.design_id as "designId"
        from public.publication_reports r
        left join public.publications pb on pb.slug = r.slug
        where r.id::text = n.raw
        limit 1
      ) x
    ), '[]'::jsonb)
  ) end
  from n
$$;

-- ---------------------------------------------------------------------------
-- One design in full
-- ---------------------------------------------------------------------------

-- The design, its owner, its versions, its publication and any hold, what
-- voters did with it, its comments (hidden ones too), every report on it,
-- the matchups and remixes it is in, and what admins did to it. Null when
-- there is no such design.
create function public.flp_admin_design_detail(p_design_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select * from public.designs where id = p_design_id),
  pb as (select * from public.publications where design_id = p_design_id),
  targets as (
    select array_remove(
      array[p_design_id::text, (select slug from pb)]
      || coalesce((select array_agg(r.id::text) from public.publication_reports r join pb on pb.slug = r.slug), '{}')
      || coalesce((select array_agg(c.id::text) from public.publication_comments c join pb on pb.slug = c.slug), '{}'),
      null
    ) as ids
  )
  select jsonb_build_object(
    'design', jsonb_build_object(
      'id', d.id, 'title', d.title, 'description', d.description, 'visibility', d.visibility,
      'headSeq', d.head_seq, 'createdAt', d.created_at, 'updatedAt', d.updated_at,
      'remixedFromSlug', d.remixed_from_slug, 'remixedFromSeq', d.remixed_from_seq,
      'remixedFromDesignId', (select o.design_id from public.publications o where o.slug = d.remixed_from_slug)
    ),
    'owner', (
      select jsonb_build_object('id', u.id, 'email', u.email, 'displayName', p.display_name, 'handle', p.handle)
      from auth.users u left join public.profiles p on p.owner_id = u.id
      where u.id = d.owner_id
    ),
    'publication', (
      select jsonb_build_object(
        'slug', pb.slug, 'status', pb.status, 'versionSeq', pb.version_seq, 'title', pb.title,
        'displayName', pb.display_name, 'publishedAt', pb.published_at, 'revokedAt', pb.revoked_at,
        'revokedBy', pb.revoked_by, 'licence', pb.licence, 'allowRemix', pb.allow_remix
      )
      from pb
    ),
    'hold', (
      select jsonb_build_object(
        'reason', h.reason, 'heldBy', h.held_by, 'heldAt', h.held_at, 'clearedBy', h.cleared_by, 'clearedAt', h.cleared_at
      )
      from public.moderation_holds h join pb on pb.slug = h.slug
    ),
    'counts', jsonb_build_object(
      'versions', (select count(*) from public.design_versions v where v.design_id = d.id),
      'versionBytes', (select coalesce(sum(v.content_bytes), 0) from public.design_versions v where v.design_id = d.id),
      'renders', (select count(*) from public.render_artifacts ra where ra.design_id = d.id),
      'votes', (select count(*) from public.publication_votes v join pb on pb.slug = v.slug),
      'colourwayPicks', (select count(*) from public.publication_colourway_picks cp join pb on pb.slug = cp.slug),
      'wearAnswers', (select count(*) from public.publication_feedback f join pb on pb.slug = f.slug),
      'wouldWear', (select count(*) from public.publication_feedback f join pb on pb.slug = f.slug where f.would_wear),
      'comments', (select count(*) from public.publication_comments c join pb on pb.slug = c.slug),
      'hiddenComments', (select count(*) from public.publication_comments c join pb on pb.slug = c.slug where c.hidden_at is not null),
      'comparisonWins', (select count(*) from public.publication_comparisons cmp join pb on pb.slug = cmp.chosen_slug),
      'matchupPicks', (select count(*) from public.matchup_picks mp join pb on pb.slug = mp.chosen_slug),
      'remixes', (select count(*) from public.designs r join pb on pb.slug = r.remixed_from_slug),
      'openReports', (select count(*) from public.publication_reports r join pb on pb.slug = r.slug where r.status = 'open')
    ),
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'seq', v.seq, 'kind', v.kind, 'label', v.label, 'bytes', v.content_bytes,
        'restoredFromSeq', v.restored_from_seq, 'createdAt', v.created_at
      ) order by v.seq desc)
      from (select * from public.design_versions v where v.design_id = d.id order by v.seq desc limit 30) v
    ), '[]'::jsonb),
    'votes', coalesce((
      select jsonb_agg(jsonb_build_object('voterId', v.voter_id, 'email', u.email, 'createdAt', v.created_at) order by v.created_at desc)
      from (
        select v.* from public.publication_votes v join pb on pb.slug = v.slug order by v.created_at desc limit 20
      ) v
      left join auth.users u on u.id = v.voter_id
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'authorId', c.author_id, 'authorEmail', u.email, 'body', c.body, 'createdAt', c.created_at,
        'hiddenAt', c.hidden_at, 'hiddenBy', c.hidden_by
      ) order by c.created_at desc)
      from (
        select c.* from public.publication_comments c join pb on pb.slug = c.slug order by c.created_at desc limit 50
      ) c
      left join auth.users u on u.id = c.author_id
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'note', r.note, 'status', r.status, 'commentId', r.comment_id,
        'reporterId', r.reporter_id, 'reporterEmail', u.email, 'createdAt', r.created_at,
        'resolvedAt', r.resolved_at, 'resolvedBy', r.resolved_by
      ) order by r.created_at desc)
      from (
        select r.* from public.publication_reports r join pb on pb.slug = r.slug order by r.created_at desc limit 50
      ) r
      left join auth.users u on u.id = r.reporter_id
    ), '[]'::jsonb),
    'matchups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', m.slug, 'otherSlug', m.other_slug, 'otherTitle', o.title, 'otherDesignId', o.design_id,
        'creatorId', m.creator_id, 'createdAt', m.created_at,
        'picksFor', (select count(*) from public.matchup_picks mp where mp.matchup_slug = m.slug and mp.chosen_slug = m.this_slug),
        'picksAgainst', (select count(*) from public.matchup_picks mp where mp.matchup_slug = m.slug and mp.chosen_slug = m.other_slug)
      ) order by m.created_at desc)
      from (
        select x.*, pb.slug as this_slug, case when x.slug_a = pb.slug then x.slug_b else x.slug_a end as other_slug
        from public.matchups x join pb on pb.slug in (x.slug_a, x.slug_b)
        order by x.created_at desc
        limit 20
      ) m
      left join public.publications o on o.slug = m.other_slug
    ), '[]'::jsonb),
    'remixes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'designId', r.id, 'title', r.title, 'ownerId', r.owner_id, 'ownerEmail', u.email, 'createdAt', r.created_at
      ) order by r.created_at desc)
      from (
        select r.* from public.designs r join pb on pb.slug = r.remixed_from_slug order by r.created_at desc limit 20
      ) r
      left join auth.users u on u.id = r.owner_id
    ), '[]'::jsonb),
    'adminActions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', aa.id, 'adminEmail', aa.admin_email, 'action', aa.action, 'targetType', aa.target_type,
        'targetId', aa.target_id, 'detail', aa.detail, 'createdAt', aa.created_at
      ) order by aa.created_at desc)
      from (
        select aa.* from public.admin_actions aa, targets t
        where aa.target_id = any (t.ids)
        order by aa.created_at desc
        limit 30
      ) aa
    ), '[]'::jsonb)
  )
  from d
$$;

-- ---------------------------------------------------------------------------
-- Every comment
-- ---------------------------------------------------------------------------

-- Comments newest first. `p_state`: all, visible, hidden, or reported (an
-- open report names it). `p_query` matches the text. `total` on every row.
create function public.flp_admin_comments(
  p_state text default 'all',
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  slug text,
  title text,
  design_id uuid,
  author_id uuid,
  author_email text,
  author_handle text,
  body text,
  created_at timestamptz,
  hidden_at timestamptz,
  hidden_by text,
  open_reports integer,
  total integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with n as (
    select
      lower(btrim(coalesce(p_query, ''))) as raw,
      '%' || replace(replace(replace(lower(btrim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  ),
  matched as (
    select c.id, c.created_at
    from public.publication_comments c, n
    where (n.raw = '' or lower(c.body) like n.pattern or c.id::text = n.raw)
      and case coalesce(p_state, 'all')
        when 'visible' then c.hidden_at is null
        when 'hidden' then c.hidden_at is not null
        when 'reported' then exists (select 1 from public.publication_reports r where r.comment_id = c.id and r.status = 'open')
        else true
      end
  ),
  page as (
    select m.id from matched m
    order by m.created_at desc, m.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  -- Only the page is joined to its publication, author and reports.
  select
    c.id, c.slug, pb.title, pb.design_id, c.author_id, u.email::text, p.handle::text, c.body, c.created_at,
    c.hidden_at, c.hidden_by,
    (select count(*)::integer from public.publication_reports r where r.comment_id = c.id and r.status = 'open'),
    (select count(*)::integer from matched)
  from page
  join public.publication_comments c on c.id = page.id
  left join public.publications pb on pb.slug = c.slug
  left join auth.users u on u.id = c.author_id
  left join public.profiles p on p.owner_id = c.author_id
  order by c.created_at desc, c.id
$$;

-- ---------------------------------------------------------------------------
-- What is happening across the site
-- ---------------------------------------------------------------------------

-- The latest events of every kind before `p_before`, newest first: sign-ups,
-- designs started, publishes and withdrawals, votes, comments, reports,
-- matchups and picks, follows, wear answers, feedback, uploads, AI calls,
-- deletions and admin actions. `p_kinds` keeps only those kinds. Each
-- source is read newest first through its own index, at most `p_limit`
-- rows, so a page costs the same however big the tables grow.
create function public.flp_admin_feed(
  p_before timestamptz default null,
  p_limit integer default 100,
  p_kinds text[] default null
)
returns table (
  kind text,
  at timestamptz,
  actor_id uuid,
  actor_email text,
  design_id uuid,
  slug text,
  title text,
  detail jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with events as (
    (select 'signup'::text as kind, u.created_at as at, u.id as actor_id, null::uuid as design_id, null::text as slug, null::text as title,
       '{}'::jsonb as detail
     from auth.users u
     where (p_kinds is null or 'signup' = any (p_kinds)) and u.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by u.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'design', d.created_at, d.owner_id, d.id, null, d.title,
       case when d.remixed_from_slug is null then '{}'::jsonb else jsonb_build_object('remixOf', d.remixed_from_slug) end
     from public.designs d
     where (p_kinds is null or 'design' = any (p_kinds)) and d.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by d.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'publish', pb.published_at, pb.owner_id, pb.design_id, pb.slug, pb.title, jsonb_build_object('status', pb.status)
     from public.publications pb
     where (p_kinds is null or 'publish' = any (p_kinds)) and pb.published_at is not null and pb.published_at < coalesce(p_before, 'infinity'::timestamptz)
     order by pb.published_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    -- Withdrawn by an operator (revoked_by), by a takedown (a hold placed
    -- as it was revoked), or else by the owner, who is then the actor.
    (select 'unpublish', x.revoked_at, case when x.by = 'owner' then x.owner_id end, x.design_id, x.slug, x.title,
       jsonb_build_object('by', x.by, 'status', x.status)
     from (
       select pb.*, coalesce(
         pb.revoked_by,
         (select h.held_by from public.moderation_holds h where h.slug = pb.slug and h.held_at between pb.revoked_at - interval '5 seconds' and pb.revoked_at + interval '5 seconds'),
         'owner'
       ) as by
       from public.publications pb
       where (p_kinds is null or 'unpublish' = any (p_kinds)) and pb.revoked_at is not null and pb.revoked_at < coalesce(p_before, 'infinity'::timestamptz)
       order by pb.revoked_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)
     ) x)
    union all
    (select 'vote', v.created_at, v.voter_id, null, v.slug, null, '{}'::jsonb
     from public.publication_votes v
     where (p_kinds is null or 'vote' = any (p_kinds)) and v.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by v.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'comment', c.created_at, c.author_id, null, c.slug, null,
       jsonb_build_object('id', c.id, 'body', left(c.body, 200), 'hidden', c.hidden_at is not null)
     from public.publication_comments c
     where (p_kinds is null or 'comment' = any (p_kinds)) and c.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by c.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'report', r.created_at, r.reporter_id, null, r.slug, null,
       jsonb_build_object('id', r.id, 'reason', r.reason, 'status', r.status, 'onComment', r.comment_id is not null)
     from public.publication_reports r
     where (p_kinds is null or 'report' = any (p_kinds)) and r.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by r.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'matchup', m.created_at, m.creator_id, null, m.slug_a, null, jsonb_build_object('matchup', m.slug, 'against', m.slug_b)
     from public.matchups m
     where (p_kinds is null or 'matchup' = any (p_kinds)) and m.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by m.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'pick', mp.created_at, mp.voter_id, null, mp.chosen_slug, null, jsonb_build_object('matchup', mp.matchup_slug)
     from public.matchup_picks mp
     where (p_kinds is null or 'pick' = any (p_kinds)) and mp.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by mp.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'follow', f.created_at, f.follower_id, null, null, null, jsonb_build_object('followee', f.followee_id)
     from public.follows f
     where (p_kinds is null or 'follow' = any (p_kinds)) and f.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by f.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'feedback', af.created_at, af.account_id, null, null, null,
       jsonb_build_object('rating', af.rating, 'message', left(af.message, 200), 'route', af.route)
     from public.app_feedback af
     where (p_kinds is null or 'feedback' = any (p_kinds)) and af.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by af.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'upload', a.created_at, a.owner_id, null, null, null,
       jsonb_build_object('status', a.status, 'bytes', a.byte_size, 'mime', a.mime_type)
     from public.assets a
     where (p_kinds is null or 'upload' = any (p_kinds)) and a.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by a.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'ai', ai.created_at, ai.owner_id, null, null, null,
       jsonb_build_object('model', ai.model, 'outcome', ai.outcome, 'costMicros', ai.cost_micros)
     from public.ai_usage ai
     where (p_kinds is null or 'ai' = any (p_kinds)) and ai.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by ai.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'deletion', dl.created_at, dl.owner_id, null, null, null, jsonb_build_object('what', dl.kind, 'by', dl.by) || dl.detail
     from public.deletions dl
     where (p_kinds is null or 'deletion' = any (p_kinds)) and dl.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by dl.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
    union all
    (select 'admin', aa.created_at, aa.admin_id,
       case when aa.target_type = 'design' and aa.target_id ~ '^[0-9a-f-]{36}$' then aa.target_id::uuid end,
       case when aa.target_type = 'publication' then aa.target_id end,
       null,
       jsonb_build_object('action', aa.action, 'targetType', aa.target_type, 'targetId', aa.target_id, 'adminEmail', aa.admin_email)
     from public.admin_actions aa
     where (p_kinds is null or 'admin' = any (p_kinds)) and aa.created_at < coalesce(p_before, 'infinity'::timestamptz)
     order by aa.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200))
  ),
  page as (
    select * from events order by at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)
  )
  select
    e.kind, e.at, e.actor_id, u.email::text,
    coalesce(e.design_id, pb.design_id), e.slug, coalesce(e.title, pb.title, dd.title), e.detail
  from page e
  left join auth.users u on u.id = e.actor_id
  left join public.publications pb on pb.slug = e.slug
  left join public.designs dd on dd.id = coalesce(e.design_id, pb.design_id)
  order by e.at desc
$$;

-- ---------------------------------------------------------------------------
-- Matchups ("This or that")
-- ---------------------------------------------------------------------------

-- Matchups newest first, with each side's title and picks. `total` on every row.
create function public.flp_admin_matchups(p_limit integer default 50, p_offset integer default 0)
returns table (
  slug text,
  slug_a text,
  title_a text,
  design_a uuid,
  picks_a integer,
  slug_b text,
  title_b text,
  design_b uuid,
  picks_b integer,
  creator_id uuid,
  creator_email text,
  created_at timestamptz,
  total integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.slug,
    m.slug_a, pa.title, pa.design_id,
    (select count(*)::integer from public.matchup_picks mp where mp.matchup_slug = m.slug and mp.chosen_slug = m.slug_a),
    m.slug_b, pbb.title, pbb.design_id,
    (select count(*)::integer from public.matchup_picks mp where mp.matchup_slug = m.slug and mp.chosen_slug = m.slug_b),
    m.creator_id, u.email::text, m.created_at,
    (count(*) over ())::integer
  from public.matchups m
  left join public.publications pa on pa.slug = m.slug_a
  left join public.publications pbb on pbb.slug = m.slug_b
  left join auth.users u on u.id = m.creator_id
  order by m.created_at desc, m.slug
  limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ---------------------------------------------------------------------------
-- What storage holds
-- ---------------------------------------------------------------------------

-- The storage buckets as Supabase counts them, uploads by state, pattern
-- meshes, design history, renders and thumbnails, and the ten accounts
-- holding the most.
create function public.flp_admin_storage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_buckets jsonb;
begin
  -- Supabase's own record of the buckets. Read apart, so a database that
  -- won't show it to this function still answers everything else.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('bucket', b.bucket_id, 'objects', b.objects, 'bytes', b.bytes) order by b.bytes desc), '[]'::jsonb)
    into v_buckets
    from (
      select o.bucket_id, count(*) as objects, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
      from storage.objects o
      group by o.bucket_id
    ) b;
  exception when others then
    v_buckets := null;
  end;

  return jsonb_build_object(
    'buckets', v_buckets,
    'uploads', coalesce((
      select jsonb_agg(jsonb_build_object('status', a.status, 'count', a.n, 'bytes', a.bytes) order by a.status)
      from (select status, count(*) as n, coalesce(sum(byte_size), 0) as bytes from public.assets group by status) a
    ), '[]'::jsonb),
    'patternMeshes', (
      select jsonb_build_object('count', count(*), 'ready', count(*) filter (where status = 'ready'), 'bytes', coalesce(sum(byte_size), 0))
      from public.pattern_meshes
    ),
    'versions', (
      select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(content_bytes), 0)) from public.design_versions
    ),
    'renders', (
      select jsonb_build_object('count', count(*), 'ready', count(*) filter (where status = 'ready')) from public.render_artifacts
    ),
    'thumbnails', (select count(*) from public.design_thumbnails),
    'topAccounts', coalesce((
      select jsonb_agg(jsonb_build_object('accountId', t.owner_id, 'email', u.email, 'uploads', t.n, 'bytes', t.bytes) order by t.bytes desc)
      from (
        select owner_id, count(*) as n, sum(byte_size) as bytes
        from public.assets
        where status = 'ready'
        group by owner_id
        order by sum(byte_size) desc
        limit 10
      ) t
      left join auth.users u on u.id = t.owner_id
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- One account's activity
-- ---------------------------------------------------------------------------

-- What flp_admin_user_detail leaves out: the account's comments, follows,
-- uploads, pattern meshes, matchups and picks, votes cast, feedback it
-- sent, refusals of the last 30 days, recent AI calls and designs it
-- deleted. Null when there is no such account.
create function public.flp_admin_user_activity(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'profilePublic', coalesce((select p.profile_public from public.profiles p where p.owner_id = u.id), false),
    'follows', jsonb_build_object(
      'followers', (select count(*) from public.follows f where f.followee_id = u.id),
      'following', (select count(*) from public.follows f where f.follower_id = u.id),
      'recentFollowers', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.follower_id, 'email', fu.email, 'createdAt', f.created_at) order by f.created_at desc)
        from (select * from public.follows f where f.followee_id = u.id order by f.created_at desc limit 10) f
        left join auth.users fu on fu.id = f.follower_id
      ), '[]'::jsonb),
      'recentFollowing', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.followee_id, 'email', fu.email, 'createdAt', f.created_at) order by f.created_at desc)
        from (select * from public.follows f where f.follower_id = u.id order by f.created_at desc limit 10) f
        left join auth.users fu on fu.id = f.followee_id
      ), '[]'::jsonb)
    ),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'slug', c.slug, 'title', pb.title, 'designId', pb.design_id, 'body', c.body,
        'createdAt', c.created_at, 'hiddenAt', c.hidden_at, 'hiddenBy', c.hidden_by
      ) order by c.created_at desc)
      from (select * from public.publication_comments c where c.author_id = u.id order by c.created_at desc limit 20) c
      left join public.publications pb on pb.slug = c.slug
    ), '[]'::jsonb),
    'votes', coalesce((
      select jsonb_agg(jsonb_build_object('slug', v.slug, 'title', pb.title, 'designId', pb.design_id, 'createdAt', v.created_at) order by v.created_at desc)
      from (select * from public.publication_votes v where v.voter_id = u.id order by v.created_at desc limit 20) v
      left join public.publications pb on pb.slug = v.slug
    ), '[]'::jsonb),
    'uploads', jsonb_build_object(
      'byStatus', coalesce((
        select jsonb_agg(jsonb_build_object('status', a.status, 'count', a.n, 'bytes', a.bytes) order by a.status)
        from (select status, count(*) as n, coalesce(sum(byte_size), 0) as bytes from public.assets a where a.owner_id = u.id group by status) a
      ), '[]'::jsonb),
      'recent', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id, 'status', a.status, 'mime', a.mime_type, 'bytes', a.byte_size, 'width', a.width, 'height', a.height,
          'rejection', a.rejection_reason, 'createdAt', a.created_at
        ) order by a.created_at desc)
        from (select * from public.assets a where a.owner_id = u.id order by a.created_at desc limit 10) a
      ), '[]'::jsonb)
    ),
    'patternMeshes', (
      select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(byte_size), 0)) from public.pattern_meshes pm where pm.owner_id = u.id
    ),
    'matchups', coalesce((
      select jsonb_agg(jsonb_build_object('slug', m.slug, 'slugA', m.slug_a, 'slugB', m.slug_b, 'createdAt', m.created_at) order by m.created_at desc)
      from (select * from public.matchups m where m.creator_id = u.id order by m.created_at desc limit 10) m
    ), '[]'::jsonb),
    'matchupPicks', (select count(*) from public.matchup_picks mp where mp.voter_id = u.id),
    'wearAnswers', (select count(*) from public.publication_feedback f where f.voter_id = u.id),
    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object('id', af.id, 'rating', af.rating, 'message', af.message, 'route', af.route, 'createdAt', af.created_at) order by af.created_at desc)
      from (select * from public.app_feedback af where af.account_id = u.id order by af.created_at desc limit 10) af
    ), '[]'::jsonb),
    'refusals', coalesce((
      select jsonb_agg(jsonb_build_object('kind', r.kind, 'bucket', r.bucket, 'count', r.n, 'lastAt', r.last_at) order by r.n desc)
      from (
        select kind, bucket, sum(count)::integer as n, max(last_at) as last_at
        from public.ops_refusals r
        where r.owner_id = u.id and r.day >= (now() at time zone 'utc')::date - 30
        group by kind, bucket
      ) r
    ), '[]'::jsonb),
    'ai', coalesce((
      select jsonb_agg(jsonb_build_object('model', ai.model, 'outcome', ai.outcome, 'costMicros', ai.cost_micros, 'createdAt', ai.created_at) order by ai.created_at desc)
      from (select * from public.ai_usage ai where ai.owner_id = u.id order by ai.created_at desc limit 10) ai
    ), '[]'::jsonb),
    'deletedDesigns', coalesce((
      select jsonb_agg(jsonb_build_object('by', dl.by, 'detail', dl.detail, 'createdAt', dl.created_at) order by dl.created_at desc)
      from (select * from public.deletions dl where dl.owner_id = u.id and dl.kind = 'design' order by dl.created_at desc limit 10) dl
    ), '[]'::jsonb)
  )
  from auth.users u
  where u.id = p_user_id
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  public.flp_unhide_comment_operator(uuid),
  public.flp_admin_search(text, integer),
  public.flp_admin_design_detail(uuid),
  public.flp_admin_comments(text, text, integer, integer),
  public.flp_admin_feed(timestamptz, integer, text[]),
  public.flp_admin_matchups(integer, integer),
  public.flp_admin_storage(),
  public.flp_admin_user_activity(uuid)
from public, anon, authenticated;

grant execute on function
  public.flp_unhide_comment_operator(uuid),
  public.flp_admin_search(text, integer),
  public.flp_admin_design_detail(uuid),
  public.flp_admin_comments(text, text, integer, integer),
  public.flp_admin_feed(timestamptz, integer, text[]),
  public.flp_admin_matchups(integer, integer),
  public.flp_admin_storage(),
  public.flp_admin_user_activity(uuid)
to service_role;
