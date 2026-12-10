-- Staged uploads count toward a cap (technical pass, Dec 2026).
--
-- POST /assets reserves a staged row and a signed URL for a 10 MB original.
-- The 100 MB quota (flp_guard_asset_quota) is only checked when a row
-- becomes ready, so originals that were uploaded but never finalized were
-- unlimited until the orphan sweep ran: at the upload limit, one account
-- could park about 200 MB a minute in storage.
--
-- Now an account can hold at most 40 staged reservations from the last
-- day. A normal upload is finalized within seconds, so only abandoned ones
-- accumulate. Additive: a new trigger on insert; existing rows and the
-- previous release's calls are unchanged (they see the same FL429 code the
-- quota already raises).

create or replace function public.flp_guard_staged_assets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'staged' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('flp:assets:' || new.owner_id::text, 0));

  if (
    select count(*) from public.assets
    where owner_id = new.owner_id
      and status = 'staged'
      and created_at > now() - interval '1 day'
  ) >= 40 then
    raise exception 'Too many uploads are waiting to finish. Try again later.'
      using errcode = 'FL429';
  end if;

  return new;
end;
$$;

revoke all on function public.flp_guard_staged_assets() from public, anon, authenticated;

drop trigger if exists assets_guard_staged on public.assets;
create trigger assets_guard_staged
  before insert on public.assets
  for each row execute function public.flp_guard_staged_assets();

-- The count above reads an owner's recent staged rows.
create index if not exists assets_owner_staged_idx
  on public.assets (owner_id, created_at) where status = 'staged';
