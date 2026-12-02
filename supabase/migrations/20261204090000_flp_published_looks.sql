-- Published looks: a publication's pictures can show the design the way its
-- designer presents it, beside the five garment views.
--
-- - `look_front`, `look_back`: the garment worn by the design's figure.
-- - `colourway_2` … `colourway_4`: the lead picture (on the figure, else
--   the garment's front) in the colourway at that position. Four is
--   COLOURWAY_LIMITS.max; the first colourway is the design as drawn.
--
-- Only the kind allow-list widens. Every existing row stays valid, and the
-- previous release never writes or reads the new kinds (its uploads carry
-- exactly the five views; its public reads list the views by name), so it
-- runs unchanged against this schema. Which kinds a version may hold (a
-- look only with a figure, a colourway only up to its count) is checked in
-- the API (uploadRenders), which reads the version.

alter table public.render_artifacts
  drop constraint render_artifacts_kind_check;

alter table public.render_artifacts
  add constraint render_artifacts_kind_check check (
    kind in (
      'atlas', 'view_front', 'view_back', 'view_left', 'view_right',
      'view_three_quarter', 'og',
      'look_front', 'look_back',
      'colourway_2', 'colourway_3', 'colourway_4'
    )
  );
