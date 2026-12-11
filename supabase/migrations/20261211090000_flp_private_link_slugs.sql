-- A link-only design's link can't be guessed (beta audit, 11 Dec).
--
-- A new publication's slug was its title plus four random characters
-- ("tee-k3f9"): about 1.7 million possibilities per title, and an untitled
-- design's base is just its garment. That is fine for a listed design, whose
-- link is public anyway, but "Only people with the link" has to mean it. So a
-- design first published link-only gets 16 random hex characters (64 bits),
-- the form every slug had before 2 Dec: `publications_slug_check` and
-- `PUBLICATION_SLUG` in apps/web/src/lib/publication-slug.ts already accept
-- it, so nothing else changes.
--
-- Unchanged: the slug is still chosen once and kept. A design first
-- published to everyone keeps its readable link if it later goes link-only
-- (votes, comments and matchups hang off the slug, and the owner's 9 Dec
-- decision is that the link keeps working); existing publications keep
-- their links.

create function public.flp_private_slug()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_slug text;
begin
  for attempt in 1..20 loop
    -- The first and last eight hex characters of a v4 UUID are all random.
    v_slug := left(replace(gen_random_uuid()::text, '-', ''), 8)
      || right(replace(gen_random_uuid()::text, '-', ''), 8);

    if not exists (select 1 from public.publications where slug = v_slug) then
      return v_slug;
    end if;
  end loop;

  raise exception 'could not find a free slug' using errcode = 'FL409';
end;
$$;

revoke all on function public.flp_private_slug() from public, anon, authenticated;
grant execute on function public.flp_private_slug() to service_role;

-- As in 20261209150000_flp_remix_off_by_default; only the new slug changes.
create or replace function public.flp_publish_version(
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
    coalesce(
      v_publication.slug,
      case
        when v_status = 'unlisted' then public.flp_private_slug()
        else public.flp_new_slug(v_design.title, v_template_id)
      end
    ),
    p_design_id, p_owner_id, p_seq, v_status, nullif(btrim(p_display_name), ''),
    v_design.title,
    case
      when v_status = 'unlisted' then false
      when v_licence <> 'all_rights_reserved' then true
      else coalesce(p_allow_remix, false)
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
