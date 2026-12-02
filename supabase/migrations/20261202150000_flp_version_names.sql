-- FLP version names (2 Dec): the owner can name any saved version
-- ("Before the big print"), not only a checkpoint as it is saved.
--
-- 1. Versions stay immutable, except their name: flp_name_version turns a
--    flag on for its own update, and the trigger lets that update through
--    only when nothing but `label` changes.
-- 2. A named autosave is kept like a checkpoint: pruning skips it.
-- 3. At most 100 named versions per design, as for checkpoints.

create or replace function public.flp_reject_version_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
    and (
      current_setting('flp.allow_version_delete', true) = 'on'
      or pg_trigger_depth() > 1
    ) then
    return old;
  end if;

  if tg_op = 'UPDATE'
    and current_setting('flp.allow_version_label', true) = 'on'
    and (to_jsonb(new) - 'label') = (to_jsonb(old) - 'label') then
    return new;
  end if;

  raise exception 'design versions are immutable'
    using errcode = 'FL422';
end;
$$;

revoke all on function public.flp_reject_version_mutation()
from public, anon, authenticated;

create function public.flp_name_version(
  p_owner_id uuid,
  p_design_id uuid,
  p_seq integer,
  p_label text default null
)
returns public.design_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text := nullif(btrim(p_label), '');
  v_version public.design_versions;
begin
  perform public.flp_lock_owned_design(p_owner_id, p_design_id);

  if v_label is not null and char_length(v_label) > 60 then
    raise exception 'Use at most 60 characters' using errcode = 'FL422';
  end if;

  select * into v_version
  from public.design_versions
  where design_id = p_design_id and seq = p_seq;

  if not found then
    raise exception 'version not found' using errcode = 'FL404';
  end if;

  if v_label is not null and v_version.label is null and (
    select count(*) from public.design_versions
    where design_id = p_design_id and label is not null
  ) >= 100 then
    raise exception 'This design has 100 named versions, the most it can keep.'
      using errcode = 'FL429';
  end if;

  perform set_config('flp.allow_version_label', 'on', true);

  update public.design_versions
  set label = v_label
  where design_id = p_design_id and seq = p_seq
  returning * into v_version;

  perform set_config('flp.allow_version_label', 'off', true);
  return v_version;
end;
$$;

create or replace function public.flp_prune_autosaves(p_design_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_pruned integer;
begin
  perform set_config('flp.allow_version_delete', 'on', true);

  with keep_recent as (
    select seq from public.design_versions
    where design_id = p_design_id and kind = 'autosave'
    order by seq desc
    limit 100
  )
  delete from public.design_versions v
  where v.design_id = p_design_id
    and v.kind = 'autosave'
    -- A version someone named is kept, like a checkpoint.
    and v.label is null
    and v.seq not in (select seq from keep_recent)
    and v.seq <> (select head_seq from public.designs where id = p_design_id)
    and not exists (
      select 1 from public.publications p
      where p.design_id = p_design_id and p.version_seq = v.seq
    )
    and not exists (
      select 1 from public.render_artifacts r
      where r.design_id = p_design_id and r.version_seq = v.seq
    )
    and not exists (
      select 1 from public.design_versions s
      where s.design_id = p_design_id and s.restored_from_seq = v.seq
    );

  get diagnostics v_pruned = row_count;
  perform set_config('flp.allow_version_delete', 'off', true);
  return v_pruned;
end;
$$;

revoke all on function
  public.flp_name_version(uuid, uuid, integer, text),
  public.flp_prune_autosaves(uuid)
from public, anon, authenticated;

grant execute on function
  public.flp_name_version(uuid, uuid, integer, text)
to service_role;
