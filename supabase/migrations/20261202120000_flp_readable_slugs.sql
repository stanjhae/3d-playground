-- Readable share links: a new publication's slug is built from its title
-- and a short random suffix ("midnight-bloom-k3f9") instead of 16 hex
-- characters. Existing slugs are untouched and keep working: a slug is
-- either the old 16-hex form (never has a hyphen) or the readable form
-- (always ends in "-" and four characters), so the two never collide.
--
-- The slug is still chosen once, on first publish, and kept for the
-- design's lifetime (renaming and republishing keep the same link), and a
-- tombstone still holds it after the design is deleted.
--
-- Must match `PUBLICATION_SLUG` in apps/web/src/lib/publication-slug.ts.

alter table public.publications
  drop constraint publications_slug_check;

alter table public.publications
  add constraint publications_slug_check check (
    slug ~ '^[a-f0-9]{16}$'
    or (
      char_length(slug) <= 48
      and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]{4}$'
    )
  );

-- The readable part of a slug: the title in lowercase ASCII words joined by
-- hyphens, at most 32 characters, cut at a word where it can be. A title
-- still under the name a new design starts with ("Untitled hoodie") is
-- named after its garment ("hoodie"); a title with no Latin letters or
-- digits falls back to the garment of the published template, then
-- "design". Must list the same garments as `GARMENTS` in garments.ts
-- (publication-slug.test.ts checks).
create function public.flp_slug_base(p_title text, p_template_id text default null)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text := lower(btrim(coalesce(p_title, '')));
  v_base text;
  v_cut text;
begin
  if v_title in (
    'untitled gown', 'untitled tee', 'untitled slip', 'untitled shirt & skirt',
    'untitled coat', 'untitled shorts suit', 'untitled hoodie',
    'untitled overall dress', 'untitled trouser suit', 'untitled vest',
    'untitled crop top', 'untitled dress', 'untitled trousers', 'untitled jacket'
  ) then
    v_title := substr(v_title, char_length('untitled ') + 1);
  end if;

  -- Common accented Latin letters to their plain ones; anything else that
  -- isn't a-z or 0-9 separates words.
  v_base := replace(replace(replace(replace(v_title, 'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'ø', 'o');
  v_base := translate(
    v_base,
    'àáâãäåāăąçćčďèéêëēĕėęěğìíîïīĭįıłñńňòóôõöōŏőřśşšţťùúûüūŭůűųýÿźżž',
    'aaaaaaaaacccdeeeeeeeeegiiiiiiiilnnnooooooooorsssttuuuuuuuuuyyzzz'
  );
  v_base := btrim(regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'), '-');

  if char_length(v_base) > 32 then
    v_cut := left(v_base, 33);
    -- Cut at the last whole word when that keeps at least half the length.
    if position('-' in reverse(v_cut)) > 0
      and char_length(v_cut) - position('-' in reverse(v_cut)) >= 16 then
      v_base := left(v_cut, char_length(v_cut) - position('-' in reverse(v_cut)));
    else
      v_base := left(v_base, 32);
    end if;
    v_base := btrim(v_base, '-');
  end if;

  if v_base = '' then
    v_base := coalesce(
      nullif(regexp_replace(lower(split_part(coalesce(p_template_id, ''), '-', 1)), '[^a-z0-9]', '', 'g'), ''),
      'design'
    );
  end if;

  return v_base;
end;
$$;

-- A free slug for a new publication: the base plus "-" and four random
-- lowercase letters or digits, tried again on the rare clash.
create function public.flp_new_slug(p_title text, p_template_id text default null)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_base text := public.flp_slug_base(p_title, p_template_id);
  v_alphabet constant text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  v_bytes bytea;
  v_suffix text;
  v_slug text;
begin
  for attempt in 1..20 loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_suffix := '';
    for i in 0..3 loop
      v_suffix := v_suffix || substr(v_alphabet, 1 + get_byte(v_bytes, i) % 36, 1);
    end loop;
    v_slug := v_base || '-' || v_suffix;

    if not exists (select 1 from public.publications where slug = v_slug) then
      return v_slug;
    end if;
  end loop;

  raise exception 'could not find a free slug' using errcode = 'FL409';
end;
$$;

revoke all on function public.flp_slug_base(text, text) from public, anon, authenticated;
revoke all on function public.flp_new_slug(text, text) from public, anon, authenticated;
grant execute on function public.flp_slug_base(text, text) to service_role;
grant execute on function public.flp_new_slug(text, text) to service_role;

create or replace function public.flp_publish_version(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_display_name text default null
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
begin
  v_design := public.flp_lock_owned_design(p_owner_id, p_design_id);

  select v.content -> 'template' ->> 'id' into v_template_id
  from public.design_versions v
  where v.design_id = p_design_id and v.seq = p_seq;

  if not found then
    raise exception 'version not found' using errcode = 'FL404';
  end if;

  -- An existing publication (live, revoked or held) keeps its slug: the
  -- insert's slug is only used for a design's first publication.
  select * into v_publication
  from public.publications
  where design_id = p_design_id;

  insert into public.publications (
    slug, design_id, owner_id, version_seq, status, display_name, title,
    published_at, updated_at
  )
  values (
    coalesce(v_publication.slug, public.flp_new_slug(v_design.title, v_template_id)),
    p_design_id, p_owner_id, p_seq, 'published', nullif(btrim(p_display_name), ''),
    v_design.title, now(), now()
  )
  on conflict (design_id) do update
  set version_seq = excluded.version_seq,
    status = 'published',
    display_name = excluded.display_name,
    title = excluded.title,
    published_at = now(),
    revoked_at = null,
    updated_at = now()
  returning * into v_publication;

  update public.designs
  set visibility = 'published', updated_at = now()
  where id = p_design_id;

  return v_publication;
end;
$$;

revoke all on function public.flp_publish_version(uuid, uuid, integer, text)
from public, anon, authenticated;

grant execute on function public.flp_publish_version(uuid, uuid, integer, text)
to service_role;
