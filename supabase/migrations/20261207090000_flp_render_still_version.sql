-- Refresh published pictures: each render records which studio drew it.
--
-- `still_version` is `STILL_RENDERER_VERSION` (src/lib/still-version.ts)
-- when the picture was captured: the stage, figure and framing. When a
-- studio change makes the same saved version photograph differently, the
-- constant goes up, and the owner of a publication whose pictures are older
-- is offered "Refresh pictures", which re-draws them over the same version.
-- An upload replaces a ready picture only when it was drawn by a strictly
-- newer studio (enforced in the API, uploadRenders), so pictures stay
-- write-once within one studio version.
--
-- Additive and readable by the previous release: the column is nullable
-- with no default, the old code neither selects nor writes it, and rows
-- written before this migration have none (no backfill). The API reads a
-- missing version as the oldest, so every earlier publication is offered
-- the refresh once.

alter table public.render_artifacts
  add column still_version integer
    check (still_version is null or still_version between 1 and 1000);

comment on column public.render_artifacts.still_version is
  'Studio look (STILL_RENDERER_VERSION) that drew the picture; null for pictures stored before it was recorded.';
