-- Remixing: a signed-in visitor copies a published design into their own
-- studio as a new private draft that keeps credit to the original.
--
-- - `publications.allow_remix`: the designer's choice, made when they
--   publish. Publications that existed before this migration are off: their
--   designers never chose, and an off switch only hides a button, while an
--   on switch they never agreed to would hand their work out. New
--   publications are on unless the designer turns it off.
-- - `designs.remixed_from_slug` / `remixed_from_seq`: which publication, and
--   which published version of it, a design was copied from. The slug is the
--   publication's public, lifetime identity; the original's design id stays
--   private. Credit is read live, so an unpublished or deleted original stops
--   being linked, and a name its designer cleared is not shown.
-- - `flp_remix_publication`: copies the published version (never a draft) and
--   the uploaded images it draws into a new design owned by the caller. The
--   API has already copied each image's bytes under the caller's own storage
--   prefix; this re-checks every rule and writes the rows in one transaction.
--
-- RLS is unchanged: owners read only their own designs and assets, so a
-- remix's row (and its `remixed_from_*`) is private to the person who made
-- it. The public sees remixes only through `flp_publication_remixes`, which
-- lists published ones.

alter table public.publications
  add column allow_remix boolean not null default false;

alter table public.designs
  add column remixed_from_slug text
    references public.publications (slug) on delete set null,
  add column remixed_from_seq integer
    check (remixed_from_seq is null or remixed_from_seq >= 1),
  add constraint designs_remixed_from_pair
    check ((remixed_from_slug is null) or (remixed_from_seq is not null));

create index designs_remixed_from_idx
  on public.designs (remixed_from_slug)
  where remixed_from_slug is not null;

-- ---------------------------------------------------------------------------
-- Publishing records the choice
-- ---------------------------------------------------------------------------

-- A new argument changes the signature; drop the old one so a call by name
-- can't be ambiguous between the two.
drop function public.flp_publish_version(uuid, uuid, integer, text);

-- p_allow_remix null keeps the publication's current choice; a first
-- publication with no choice sent is on (the publish review's default).
create function public.flp_publish_version(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_display_name text default null,
  p_allow_remix boolean default null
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

  -- As in 20261202120000_flp_readable_slugs: an existing publication (live,
  -- revoked or held) keeps its slug; a first one gets a readable slug.
  select * into v_publication
  from public.publications
  where design_id = p_design_id;

  insert into public.publications (
    slug, design_id, owner_id, version_seq, status, display_name, title,
    allow_remix, published_at, updated_at
  )
  values (
    coalesce(v_publication.slug, public.flp_new_slug(v_design.title, v_template_id)),
    p_design_id, p_owner_id, p_seq, 'published', nullif(btrim(p_display_name), ''),
    v_design.title, coalesce(p_allow_remix, true), now(), now()
  )
  on conflict (design_id) do update
  set version_seq = excluded.version_seq,
    status = 'published',
    display_name = excluded.display_name,
    title = excluded.title,
    allow_remix = coalesce(p_allow_remix, public.publications.allow_remix),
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

-- ---------------------------------------------------------------------------
-- Remixing
-- ---------------------------------------------------------------------------

-- p_assets: [{"from": "<the original's asset id>", "to": "<the copy's id>"}],
-- one per uploaded image the copied document draws. The copy's bytes are
-- already at `<p_owner_id>/<to>/normalized`.
create function public.flp_remix_publication(
  p_owner_id uuid,
  p_slug text,
  p_seq integer,
  p_mutation_key uuid,
  p_content jsonb,
  p_content_hash text,
  p_assets jsonb default '[]'::jsonb
)
returns public.design_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.design_versions;
  v_publication public.publications;
  v_design public.designs;
  v_pair jsonb;
  v_source public.assets;
  v_to text;
begin
  perform public.flp_require_owner(p_owner_id);

  -- Idempotent retry: the same key returns the remix it made.
  select * into v_existing
  from public.design_versions
  where owner_id = p_owner_id and mutation_key = p_mutation_key;

  if found then
    if v_existing.seq <> 1 or v_existing.content_hash <> p_content_hash or not exists (
      select 1 from public.designs
      where id = v_existing.design_id and remixed_from_slug = p_slug
    ) then
      raise exception 'mutation key reused with different content'
        using errcode = 'FL409';
    end if;

    return v_existing;
  end if;

  -- Held for the transaction, so the original can't be unpublished or
  -- switched off between this check and the copy.
  select * into v_publication
  from public.publications
  where slug = p_slug
  for share;

  if not found or v_publication.status <> 'published'
    or v_publication.version_seq is distinct from p_seq then
    raise exception 'This design is not available' using errcode = 'FL404';
  end if;

  if not v_publication.allow_remix then
    raise exception 'The designer hasn’t allowed remixes of this design.'
      using errcode = 'FL403';
  end if;

  if jsonb_typeof(p_assets) is distinct from 'array' then
    raise exception 'assets must be an array' using errcode = 'FL422';
  end if;

  -- The same per-account design limit as creating one.
  perform pg_advisory_xact_lock(hashtextextended('flp:designs:' || p_owner_id::text, 0));

  if (select count(*) from public.designs where owner_id = p_owner_id) >= 20 then
    raise exception 'You have 20 designs, the most an account can keep. Delete one to create another.'
      using errcode = 'FL429';
  end if;

  -- Each copied image: only a ready upload of the original's own designer,
  -- and only into the caller's own prefix. Inserted staged and then settled,
  -- so the 100 MB upload quota applies exactly as for an upload.
  for v_pair in select * from jsonb_array_elements(p_assets) loop
    v_to := v_pair ->> 'to';

    select * into v_source
    from public.assets
    where id = v_pair ->> 'from'
      and owner_id = v_publication.owner_id
      and status = 'ready';

    if not found or v_to is null then
      raise exception 'image not found' using errcode = 'FL404';
    end if;

    insert into public.assets (id, owner_id, status)
    values (v_to, p_owner_id, 'staged')
    on conflict (id) do nothing;

    if not exists (
      select 1 from public.assets where id = v_to and owner_id = p_owner_id and status = 'staged'
    ) then
      raise exception 'asset id already used' using errcode = 'FL409';
    end if;

    update public.assets
    set status = 'ready',
      mime_type = v_source.mime_type,
      byte_size = v_source.byte_size,
      width = v_source.width,
      height = v_source.height,
      sha256 = v_source.sha256,
      storage_path = p_owner_id::text || '/' || v_to || '/normalized'
    where id = v_to;
  end loop;

  insert into public.designs (owner_id, title, remixed_from_slug, remixed_from_seq)
  values (
    p_owner_id,
    left('Remix of ' || coalesce(nullif(btrim(v_publication.title), ''), 'a design'), 80),
    p_slug,
    p_seq
  )
  returning * into v_design;

  return public.flp_append_version(
    v_design, null, p_mutation_key, 'checkpoint', null, p_content,
    p_content_hash, null
  );
end;
$$;

-- The credit a design shows: the publication it was remixed from while that
-- is still public. Null when it isn't a remix, or the original is gone.
create function public.flp_remix_credit(p_slug text)
returns table (slug text, title text, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug, p.title, p.display_name
  from public.publications p
  where p.slug = p_slug and p.status = 'published';
$$;

-- What a published design's page shows about remixing: whether it may be
-- remixed, what it was remixed from (while that is public), and its public
-- remixes, newest first. Private remixes are neither counted nor listed.
create function public.flp_publication_remixes(p_slug text, p_limit integer default 12)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with this as (
    select p.slug, p.allow_remix, p.design_id
    from public.publications p
    where p.slug = p_slug and p.status = 'published'
  ),
  source as (
    select c.slug, c.title, c.display_name
    from this
    join public.designs d on d.id = this.design_id
    join public.publications c on c.slug = d.remixed_from_slug and c.status = 'published'
  ),
  remixes as (
    select r.slug, r.title, r.display_name, r.published_at
    from this
    join public.designs d on d.remixed_from_slug = this.slug
    join public.publications r on r.design_id = d.id and r.status = 'published'
  )
  select case when not exists (select 1 from this) then null else jsonb_build_object(
    'allowRemix', (select allow_remix from this),
    'remixOf', (select jsonb_build_object('slug', slug, 'title', title, 'displayName', display_name) from source),
    'count', (select count(*) from remixes),
    'remixes', coalesce((
      select jsonb_agg(jsonb_build_object('slug', slug, 'title', title, 'displayName', display_name) order by published_at desc)
      from (select * from remixes order by published_at desc limit greatest(0, least(p_limit, 50))) newest
    ), '[]'::jsonb)
  ) end;
$$;

revoke all on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean),
  public.flp_remix_publication(uuid, text, integer, uuid, jsonb, text, jsonb),
  public.flp_remix_credit(text),
  public.flp_publication_remixes(text, integer)
from public, anon, authenticated;

grant execute on function
  public.flp_publish_version(uuid, uuid, integer, text, boolean),
  public.flp_remix_publication(uuid, text, integer, uuid, jsonb, text, jsonb),
  public.flp_remix_credit(text),
  public.flp_publication_remixes(text, integer)
to service_role;
