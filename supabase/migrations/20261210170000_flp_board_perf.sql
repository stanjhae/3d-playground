-- Board, feed and account-deletion speed (technical pass, Dec 2026).
--
-- Additive and readable by the previous release:
--   * new indexes only (`if not exists`);
--   * two nullable columns on publications, filled by a trigger, that the
--     previous release never reads or writes;
--   * flp_board_entries is replaced in place with the same signature and the
--     same result, reading the template from those columns instead of
--     decompressing each published version's whole `content`.
--
-- No row changes meaning; nothing is dropped.

-- ---------------------------------------------------------------------------
-- Foreign keys to auth.users / publications without an index: deleting an
-- account (cascade from auth.users) or a comment scanned each table whole.
-- ---------------------------------------------------------------------------

create index if not exists publication_impressions_viewer_idx
  on public.publication_impressions (viewer_id);
create index if not exists publication_comparisons_slug_low_idx
  on public.publication_comparisons (slug_low);
create index if not exists publication_comparisons_slug_high_idx
  on public.publication_comparisons (slug_high);
create index if not exists publication_feedback_voter_idx
  on public.publication_feedback (voter_id);
create index if not exists publication_colourway_picks_voter_idx
  on public.publication_colourway_picks (voter_id);
create index if not exists vote_signals_voter_idx
  on public.vote_signals (voter_id);
-- vote_audit_voter_idx, publication_reports_reporter_idx and
-- publication_votes_created_idx have the same names and definitions as in
-- 20261210130000_flp_admin_360.sql, so whichever lands first makes the other
-- a no-op.
create index if not exists vote_audit_voter_idx
  on public.vote_audit (voter_id, created_at desc);
create index if not exists matchup_picks_voter_idx
  on public.matchup_picks (voter_id);
create index if not exists publication_reports_reporter_idx
  on public.publication_reports (reporter_id, created_at desc);
-- The existing comment index is partial (open reports only), so the cascade
-- from publication_comments scanned every resolved report.
create index if not exists publication_reports_comment_idx
  on public.publication_reports (comment_id) where comment_id is not null;
create index if not exists deletions_owner_idx
  on public.deletions (owner_id);

-- ---------------------------------------------------------------------------
-- Windowed reads: This week / This month count only recent votes and picks,
-- and Compare counts a slug's impressions over the last few days. The
-- impressions primary key leads with (slug, viewer_id), so a day range on a
-- slug read every impression it ever had.
-- ---------------------------------------------------------------------------

create index if not exists publication_votes_created_idx
  on public.publication_votes (created_at desc);
create index if not exists publication_comparisons_created_idx
  on public.publication_comparisons (created_at) include (chosen_slug, slug_low, slug_high, voter_id);
create index if not exists publication_impressions_slug_day_idx
  on public.publication_impressions (slug, shown_on);

-- ---------------------------------------------------------------------------
-- The published version's template, kept on the publication
-- ---------------------------------------------------------------------------
--
-- flp_board_entries (the board, the Vote feed twice per page, Compare twice,
-- profiles, following) read `content -> 'template'` of every live
-- publication's version, which decompresses the whole document (up to 2 MB)
-- per row per call. The trigger copies the two strings once, when a version
-- is published, from whichever release does the publishing.

alter table public.publications
  add column if not exists template_id text,
  add column if not exists template_version text;

comment on column public.publications.template_id is
  'content.template.id of the published version (copied by publications_stamp_template); null when the version has none (a tee).';
comment on column public.publications.template_version is
  'content.template.version of the published version (copied by publications_stamp_template).';

create or replace function public.flp_stamp_publication_template()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.design_id is null or new.version_seq is null then
    new.template_id := null;
    new.template_version := null;
  else
    select v.content -> 'template' ->> 'id', v.content -> 'template' ->> 'version'
    into new.template_id, new.template_version
    from public.design_versions v
    where v.design_id = new.design_id and v.seq = new.version_seq;
  end if;
  return new;
end;
$$;

revoke all on function public.flp_stamp_publication_template() from public, anon, authenticated;

drop trigger if exists publications_stamp_template on public.publications;
create trigger publications_stamp_template
  before insert or update of design_id, version_seq on public.publications
  for each row execute function public.flp_stamp_publication_template();

-- Backfill once. Only live rows matter to the board; revoked rows keep null.
update public.publications p
set template_id = v.content -> 'template' ->> 'id',
    template_version = v.content -> 'template' ->> 'version'
from public.design_versions v
where v.design_id = p.design_id
  and v.seq = p.version_seq
  and p.version_seq is not null;

-- Same signature, columns and rules as 20261127090000_flp_vote_honesty.sql;
-- only where the template comes from changes. Replaced in place, so callers
-- (flp_board_ranked, flp_vote_feed, profiles, following) are untouched.
create or replace function public.flp_board_entries(p_since timestamptz, p_template text)
returns table (
  slug text,
  owner_id uuid,
  title text,
  display_name text,
  version_seq integer,
  published_at timestamptz,
  template_id text,
  template_version text,
  vote_count integer,
  owner_handle text,
  pending_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.slug,
    p.owner_id,
    p.title,
    p.display_name,
    p.version_seq,
    p.published_at,
    p.template_id,
    p.template_version,
    coalesce(tally.counted, 0)::integer,
    case when pr.profile_public then pr.handle end,
    coalesce(tally.held, 0)::integer
  from public.publications p
  left join public.profiles pr on pr.owner_id = p.owner_id
  -- Counted and held votes for every publication in one pass; the same
  -- rules as flp_counted_votes and flp_held_votes.
  left join (
    select
      pv.slug,
      count(*) filter (
        where coalesce(u.created_at, '-infinity') <= now() - (select min_account_age from public.vote_rules)
      ) as counted,
      count(*) filter (
        where coalesce(u.created_at, '-infinity') > now() - (select min_account_age from public.vote_rules)
      ) as held
    from public.publication_votes pv
    join public.publications vp on vp.slug = pv.slug
    join auth.users u on u.id = pv.voter_id
    where pv.voter_id <> vp.owner_id
      and (p_since is null or pv.created_at >= p_since)
    group by pv.slug
  ) tally on tally.slug = p.slug
  where p.status = 'published'
    and p.title is not null
    -- A design saved before templates were pinned is a tee (garmentOfTemplate).
    and (p_template is null or coalesce(p.template_id, 'tee-crew-short') = p_template)
    and (
      select count(*)
      from public.render_artifacts r
      where r.design_id = p.design_id
        and r.version_seq = p.version_seq
        and r.status = 'ready'
        and r.kind in ('view_front', 'view_three_quarter', 'view_back')
    ) = 3;
$$;
