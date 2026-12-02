-- Mood boards (4 Dec).
--
-- While designing, the owner collects inspiration for one design: images
-- (their own uploads), colour swatches and short notes, laid out freely.
-- The board is a working note for the owner only, so it lives here and
-- not in the canonical document: publishing points at a design version and
-- remixing copies the published version's document, and neither reads this
-- table, so a board can never reach the public page or a remix. Documents
-- without a board stay byte for byte (and hash for hash) as they were.
--
-- One row per design, removed with the design (and so with the account).
-- The owner reads their own rows (RLS); every write goes through
-- flp_save_mood_board (service role), which checks ownership, the board's
-- size, that each image is one of the owner's ready uploads, and a
-- revision for compare-and-swap, so two tabs never silently overwrite
-- each other. The API checks the board's shape before it gets here.

create table public.design_mood_boards (
  design_id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  revision integer not null check (revision >= 1),
  content jsonb not null check (
    jsonb_typeof(content) = 'object'
    and jsonb_typeof(content -> 'items') = 'array'
    and octet_length(content::text) <= 32768
  ),
  updated_at timestamptz not null default now(),
  foreign key (design_id, owner_id) references public.designs (id, owner_id) on delete cascade
);

create index design_mood_boards_owner_idx on public.design_mood_boards (owner_id);

alter table public.design_mood_boards enable row level security;

create policy design_mood_boards_owner_read on public.design_mood_boards
  for select to authenticated using (owner_id = (select auth.uid()));

revoke all on public.design_mood_boards from public, anon, authenticated;
grant select on public.design_mood_boards to authenticated;

-- Saves the whole board. `p_base_revision` is the revision the client last
-- read (0 for a design with no board yet); anything else is a conflict
-- carrying the current revision as `headSeq`, like a stale design save.
create function public.flp_save_mood_board(
  p_owner_id uuid,
  p_design_id uuid,
  p_base_revision integer,
  p_content jsonb
)
returns public.design_mood_boards
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current integer;
  v_board public.design_mood_boards;
begin
  perform public.flp_lock_owned_design(p_owner_id, p_design_id);

  if p_content is null
    or jsonb_typeof(p_content) <> 'object'
    or jsonb_typeof(p_content -> 'items') <> 'array' then
    raise exception 'The mood board is not valid' using errcode = 'FL422';
  end if;

  if octet_length(p_content::text) > 32768 then
    raise exception 'The mood board is too large' using errcode = 'FL413';
  end if;

  -- Only the owner's own finished uploads may sit on their board.
  if exists (
    select 1
    from jsonb_array_elements(p_content -> 'items') item
    where item ->> 'kind' = 'image'
      and not exists (
        select 1 from public.assets a
        where a.id = item ->> 'assetId'
          and a.owner_id = p_owner_id
          and a.status = 'ready'
      )
  ) then
    raise exception 'An image on the board is not one of your uploads' using errcode = 'FL422';
  end if;

  select revision into v_current
  from public.design_mood_boards
  where design_id = p_design_id;

  if coalesce(v_current, 0) <> p_base_revision then
    raise exception 'The mood board changed elsewhere'
      using errcode = 'FL409', detail = json_build_object('headSeq', coalesce(v_current, 0))::text;
  end if;

  insert into public.design_mood_boards (design_id, owner_id, revision, content, updated_at)
  values (p_design_id, p_owner_id, 1, p_content, now())
  on conflict (design_id) do update
    set revision = public.design_mood_boards.revision + 1,
        content = excluded.content,
        updated_at = excluded.updated_at
  returning * into v_board;

  return v_board;
end;
$$;

revoke all on function public.flp_save_mood_board(uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.flp_save_mood_board(uuid, uuid, integer, jsonb) to service_role;

-- An upload kept only on a mood board is still in use: the orphan sweep
-- (scripts/cleanup-orphans.mjs) must not list it.
create or replace function public.flp_orphan_assets(p_grace interval default interval '24 hours')
returns table (id text, owner_id uuid, status text, storage_path text, byte_size integer, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.owner_id, a.status, a.storage_path, a.byte_size, a.created_at
  from public.assets a
  where a.created_at <= now() - p_grace
    and not exists (
      select 1 from public.design_versions v
      where v.owner_id = a.owner_id
        and strpos(v.content::text, '"' || a.id || '"') > 0
    )
    and not exists (
      select 1 from public.design_mood_boards b
      where b.owner_id = a.owner_id
        and strpos(b.content::text, '"' || a.id || '"') > 0
    )
  order by a.created_at;
$$;

revoke all on function public.flp_orphan_assets(interval) from public, anon, authenticated;
grant execute on function public.flp_orphan_assets(interval) to service_role;
