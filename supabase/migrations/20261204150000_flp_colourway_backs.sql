-- Colourway backs: each colourway after the first adds its back picture
-- (`colourway_2_back` … `colourway_4_back`), the back of the lead picture
-- (on the figure, else the garment's back), so the share page's back tile
-- follows the swatch picked as its lead tile already does.
--
-- Only the kind allow-list widens, as in 20261204090000_flp_published_looks:
-- every existing row stays valid, and the previous release never writes or
-- reads the new kinds, so it runs unchanged against this schema. Which kinds
-- a version may hold is checked in the API (uploadRenders).

alter table public.render_artifacts
  drop constraint render_artifacts_kind_check;

alter table public.render_artifacts
  add constraint render_artifacts_kind_check check (
    kind in (
      'atlas', 'view_front', 'view_back', 'view_left', 'view_right',
      'view_three_quarter', 'og',
      'look_front', 'look_back',
      'colourway_2', 'colourway_3', 'colourway_4',
      'colourway_2_back', 'colourway_3_back', 'colourway_4_back'
    )
  );
