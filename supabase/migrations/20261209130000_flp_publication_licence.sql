-- A licence on each publication (validation report Phase 2, FLV2-05 and
-- FLV2-11: "component permissions"; publishing must not grant reuse rights
-- by default).
--
-- - `publications.licence`: what the designer lets others do with the
--   design they see. `all_rights_reserved` (the default, and what every
--   publication from before this migration gets: those designers never
--   chose to grant anything), `cc_by_4` or `cc_by_nc_4`.
-- - A link-only (`unlisted`) publication is always `all_rights_reserved`:
--   it is shared privately, and a licence for anyone would contradict that.
-- - A CC licence grants adaptation (NC too, for non-commercial use), so a
--   public CC publication always allows remixing; the checkbox only decides
--   for `all_rights_reserved`.
-- - A remix can't be shared more freely than the design it came from: its
--   licence is capped by the source publication's current one
--   (`flp_remix_licence_cap`), and a publish over the cap is refused with
--   FL422 rather than quietly lowered, so the designer knows why.
--
-- Additive: the column has a default, and `flp_publish_version` gains a
-- trailing `p_licence` that defaults to null (keep the current licence), so
-- a caller that never sends it, such as the build deployed before this one,
-- works unchanged. Every other function that reads publications names its
-- columns or returns the row type, so the new column changes none of them.

alter table public.publications
  add column licence text not null default 'all_rights_reserved'
    check (licence in ('all_rights_reserved', 'cc_by_4', 'cc_by_nc_4'));

-- ---------------------------------------------------------------------------
-- A remix's licence cap
-- ---------------------------------------------------------------------------

-- The freest licence a design may be published under: null when it isn't a
-- remix (no cap); else its source's licence while that is live, and all
-- rights reserved once the source is revoked, held or gone. A remix is known
-- by `remixed_from_seq`, which outlives the slug: `remixed_from_slug` is set
-- null when the original's account is deleted, and that must not lift the cap.
create function public.flp_remix_licence_cap(p_design_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when d.remixed_from_seq is null then null
    else coalesce(
      (select p.licence from public.publications p
        where p.slug = d.remixed_from_slug and p.status in ('published', 'unlisted')),
      'all_rights_reserved'
    )
  end
  from public.designs d
  where d.id = p_design_id;
$$;

-- How freely each licence lets a design be shared, for comparing with a cap:
-- CC BY allows all three, CC BY-NC allows itself and all rights reserved.
create function public.flp_licence_rank(p_licence text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_licence
    when 'all_rights_reserved' then 0
    when 'cc_by_nc_4' then 1
    when 'cc_by_4' then 2
  end;
$$;

-- ---------------------------------------------------------------------------
-- Publishing chooses the licence
-- ---------------------------------------------------------------------------

drop function public.flp_publish_version(uuid, uuid, integer, text, boolean, text);

-- As in 20261209090000_flp_unlisted_links, plus p_licence. Null keeps the
-- publication's current licence; a first publication with none sent is
-- all rights reserved.
create function public.flp_publish_version(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_display_name text default null,
  p_allow_remix boolean default null,
  p_audience text default null,
  p_licence text default null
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
  v_licence text;
  v_cap text;
begin
  if p_audience is not null and p_audience not in ('public', 'link') then
    raise exception 'audience must be public or link' using errcode = 'FL422';
  end if;

  if p_licence is not null and p_licence not in ('all_rights_reserved', 'cc_by_4', 'cc_by_nc_4') then
    raise exception 'licence must be all_rights_reserved, cc_by_4 or cc_by_nc_4'
      using errcode = 'FL422';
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

  -- Link-only grants nothing; otherwise the choice sent, else the current one.
  v_licence := case
    when v_status = 'unlisted' then 'all_rights_reserved'
    else coalesce(p_licence, v_publication.licence, 'all_rights_reserved')
  end;

  -- A remix: no freer than its source allows now. Kept-as-is counts too, so
  -- a republish after the source tightened its licence asks for a choice.
  v_cap := public.flp_remix_licence_cap(p_design_id);

  if v_cap is not null and public.flp_licence_rank(v_licence) > public.flp_licence_rank(v_cap) then
    raise exception 'A remix can’t be shared more freely than the design it came from.'
      using errcode = 'FL422', detail = 'licence_above_source';
  end if;

  insert into public.publications (
    slug, design_id, owner_id, version_seq, status, display_name, title,
    allow_remix, licence, published_at, updated_at
  )
  values (
    coalesce(v_publication.slug, public.flp_new_slug(v_design.title, v_template_id)),
    p_design_id, p_owner_id, p_seq, v_status, nullif(btrim(p_display_name), ''),
    v_design.title,
    case
      when v_status = 'unlisted' then false
      when v_licence <> 'all_rights_reserved' then true
      else coalesce(p_allow_remix, true)
    end,
    v_licence,
    now(), now()
  )
  on conflict (design_id) do update
  set version_seq = excluded.version_seq,
    status = v_status,
    display_name = excluded.display_name,
    title = excluded.title,
    allow_remix = case
      when v_status = 'unlisted' then false
      when v_licence <> 'all_rights_reserved' then true
      else coalesce(p_allow_remix, public.publications.allow_remix)
    end,
    licence = v_licence,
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

revoke all on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean, text, text),
  public.flp_remix_licence_cap(uuid),
  public.flp_licence_rank(text)
from public, anon, authenticated;

grant execute on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean, text, text),
  public.flp_remix_licence_cap(uuid),
  public.flp_licence_rank(text)
to service_role;
