-- Link-only publications (validation report Phase 2, FLV2-05): a design can
-- be live at its share link without appearing in Vote, Ranking, profiles,
-- matchups or remixes.
--
-- It is a status of its own, 'unlisted', rather than a flag beside
-- 'published', so it fails closed: every feed, vote, ranking, comment,
-- matchup and remix function already reads only status = 'published' and
-- keeps leaving link-only designs out without being touched. Only the
-- functions that ask "is this link live?" learn the new status here.
--
-- designs.visibility follows: 'unlisted' while the link is live but listed
-- nowhere, so My Studio can say "Link only" without reading publications.

alter table public.publications
  drop constraint publications_status_check;

alter table public.publications
  add constraint publications_status_check
    check (status in ('published', 'unlisted', 'revoked'));

alter table public.publications
  drop constraint publications_check;

alter table public.publications
  add constraint publications_check
    check ((status in ('published', 'unlisted')) = (version_seq is not null));

alter table public.designs
  drop constraint designs_visibility_check;

alter table public.designs
  add constraint designs_visibility_check
    check (visibility in ('private', 'published', 'unlisted'));

-- ---------------------------------------------------------------------------
-- Publishing chooses the audience
-- ---------------------------------------------------------------------------

drop function public.flp_publish_version(uuid, uuid, integer, text, boolean);

-- As in 20261203100000_flp_remix, plus p_audience: 'public' or 'link'.
-- Null keeps the publication's current audience; a first publication with
-- none sent is public, as before. A link-only publication can't be remixed:
-- remixing is for designs anyone can find.
create function public.flp_publish_version(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_display_name text default null,
  p_allow_remix boolean default null,
  p_audience text default null
)
returns public.publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_design public.designs;
  v_publication public.publications;
  v_template_id text;
  v_status text;
begin
  if p_audience is not null and p_audience not in ('public', 'link') then
    raise exception 'audience must be public or link' using errcode = 'FL422';
  end if;

  v_design := public.flp_lock_owned_design(p_owner_id, p_design_id);

  select v.content -> 'template' ->> 'id' into v_template_id
  from public.design_versions v
  where v.design_id = p_design_id and v.seq = p_seq;

  if not found then
    raise exception 'version not found' using errcode = 'FL404';
  end if;

  select * into v_publication
  from public.publications
  where design_id = p_design_id;

  v_status := case
    when p_audience = 'link' then 'unlisted'
    when p_audience = 'public' then 'published'
    when v_publication.status = 'unlisted' then 'unlisted'
    else 'published'
  end;

  insert into public.publications (
    slug, design_id, owner_id, version_seq, status, display_name, title,
    allow_remix, published_at, updated_at
  )
  values (
    coalesce(v_publication.slug, public.flp_new_slug(v_design.title, v_template_id)),
    p_design_id, p_owner_id, p_seq, v_status, nullif(btrim(p_display_name), ''),
    v_design.title,
    case when v_status = 'unlisted' then false else coalesce(p_allow_remix, true) end,
    now(), now()
  )
  on conflict (design_id) do update
  set version_seq = excluded.version_seq,
    status = v_status,
    display_name = excluded.display_name,
    title = excluded.title,
    allow_remix = case
      when v_status = 'unlisted' then false
      else coalesce(p_allow_remix, public.publications.allow_remix)
    end,
    published_at = now(),
    revoked_at = null,
    updated_at = now()
  returning * into v_publication;

  update public.designs
  set visibility = v_status, updated_at = now()
  where id = p_design_id;

  return v_publication;
end;
$$;

-- ---------------------------------------------------------------------------
-- Withdrawing a link-only publication
-- ---------------------------------------------------------------------------

create or replace function public.flp_revoke_publication(
  p_owner_id uuid,
  p_design_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.flp_lock_owned_design(p_owner_id, p_design_id);

  update public.publications
  set status = 'revoked', version_seq = null, revoked_at = now(),
    updated_at = now()
  where design_id = p_design_id and status in ('published', 'unlisted');

  update public.designs
  set visibility = 'private', updated_at = now()
  where id = p_design_id;
end;
$$;

-- As in 20261116090000_flp_abuse_moderation: a report can take a link-only
-- design down too.
create or replace function public.flp_take_down_publication(
  p_slug text,
  p_reason text,
  p_held_by text
)
returns public.moderation_holds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_publication public.publications;
  v_hold public.moderation_holds;
begin
  select * into v_publication
  from public.publications
  where slug = p_slug
  for update;

  if not found then
    raise exception 'publication not found' using errcode = 'FL404';
  end if;

  insert into public.moderation_holds (slug, reason, held_by, held_at)
  values (p_slug, btrim(p_reason), btrim(p_held_by), now())
  on conflict (slug) do update
  set reason = excluded.reason,
    held_by = excluded.held_by,
    held_at = now(),
    cleared_by = null,
    cleared_at = null
  returning * into v_hold;

  update public.publications
  set status = 'revoked', version_seq = null, revoked_at = now(),
    updated_at = now()
  where slug = p_slug and status in ('published', 'unlisted');

  if v_publication.design_id is not null then
    update public.designs
    set visibility = 'private', updated_at = now()
    where id = v_publication.design_id;
  end if;

  return v_hold;
end;
$$;

-- A held design can't go live at its link either.
create or replace function public.flp_guard_moderation_hold()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('published', 'unlisted') and exists (
    select 1 from public.moderation_holds
    where slug = new.slug and cleared_at is null
  ) then
    raise exception 'this design was taken down after a report'
      using errcode = 'FL451';
  end if;

  return new;
end;
$$;

-- Publishing again, to either audience, clears the operator's name.
drop trigger publications_clear_revoked_by on public.publications;

create trigger publications_clear_revoked_by
  before update on public.publications
  for each row
  when (new.status in ('published', 'unlisted'))
  execute function public.flp_clear_revoked_by();

-- As in 20261208090000_flp_admin_insights: an operator can withdraw a
-- link-only design too.
create or replace function public.flp_revoke_publication_operator(p_design_id uuid, p_operator text)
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

  if not exists (
    select 1 from public.publications
    where design_id = p_design_id and status in ('published', 'unlisted')
  ) then
    raise exception 'That design is not published' using errcode = 'FL409';
  end if;

  perform public.flp_revoke_publication(v_owner, p_design_id);

  update public.publications
  set revoked_by = btrim(p_operator)
  where design_id = p_design_id and status = 'revoked';
end;
$$;

revoke all on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean, text)
from public, anon, authenticated;

grant execute on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean, text)
to service_role;
