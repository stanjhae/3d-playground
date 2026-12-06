-- Draft thumbnails (5 Dec, collaborator point 13).
--
-- My Studio showed the 3D front view only for a design whose published
-- version is its latest; every draft got a flat drawing. The studio now
-- captures a small front still of the 3D garment (240×260) once autosave
-- goes quiet, and stores it here for the owner's own cards.
--
-- A thumbnail is the owner's own render of their own design and is never
-- shown to anyone else, so it skips everything an upload goes through on
-- its way to the public: no `assets` row, no moderation, no publication.
-- The file lives in the private design-assets bucket at
-- <owner>/<design>/thumbs/v<seq>.<ext>, read through a URL signed as the
-- owner (the bucket's owner-prefix policy). Being under the design's own
-- folder, it is removed with the design (`deleteDesign`) and the account,
-- and the orphan sweep finds it if a design's cleanup fails.
--
-- One row per design: the version the still shows and where it is. The
-- owner reads their own row (RLS); every write goes through
-- flp_save_design_thumbnail (service role), which checks ownership and the
-- version, and never replaces a newer still with an older one. Additive
-- only: no existing row or column changes.

-- Stills are WebP where the browser can encode it, PNG where it can't.
-- Images stay checked byte by byte by the API before they are stored.
update storage.buckets
set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream']
where id = 'design-assets';

create table public.design_thumbnails (
  design_id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  version_seq integer not null check (version_seq >= 1),
  storage_path text not null check (
    char_length(storage_path) between 1 and 512
    and storage_path like owner_id::text || '/' || design_id::text || '/thumbs/%'
  ),
  updated_at timestamptz not null default now(),
  foreign key (design_id, owner_id) references public.designs (id, owner_id) on delete cascade
);

create index design_thumbnails_owner_idx on public.design_thumbnails (owner_id);

alter table public.design_thumbnails enable row level security;

create policy design_thumbnails_owner_read on public.design_thumbnails
  for select to authenticated using (owner_id = (select auth.uid()));

revoke all on public.design_thumbnails from public, anon, authenticated;
grant select on public.design_thumbnails to authenticated;

-- Points the design's thumbnail at a stored still of version `p_seq`.
-- `saved` is false (and nothing changes) when the row already shows a newer
-- version: a late upload from another tab never wins over a fresher one.
-- `previous_path` is the file the row pointed at before, when it differs,
-- for the API to remove.
create function public.flp_save_design_thumbnail(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_storage_path text
)
returns table (saved boolean, previous_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current public.design_thumbnails;
begin
  perform public.flp_lock_owned_design(p_owner_id, p_design_id);

  if not exists (
    select 1 from public.design_versions v
    where v.design_id = p_design_id and v.seq = p_seq
  ) then
    raise exception 'version not found' using errcode = 'FL404';
  end if;

  if p_storage_path is null
    or p_storage_path not like p_owner_id::text || '/' || p_design_id::text || '/thumbs/%' then
    raise exception 'The thumbnail path is not valid' using errcode = 'FL422';
  end if;

  select * into v_current
  from public.design_thumbnails
  where design_id = p_design_id;

  if found and v_current.version_seq > p_seq then
    return query select false, null::text;
    return;
  end if;

  insert into public.design_thumbnails (design_id, owner_id, version_seq, storage_path, updated_at)
  values (p_design_id, p_owner_id, p_seq, p_storage_path, now())
  on conflict (design_id) do update
    set version_seq = excluded.version_seq,
        storage_path = excluded.storage_path,
        updated_at = excluded.updated_at;

  return query select
    true,
    case
      when v_current.design_id is not null and v_current.storage_path <> p_storage_path
        then v_current.storage_path
    end;
end;
$$;

revoke all on function public.flp_save_design_thumbnail(uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.flp_save_design_thumbnail(uuid, uuid, integer, text) to service_role;
