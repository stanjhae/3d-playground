-- Workflow 1: draped meshes keyed by drape-engine version too.
--
-- The drape engine (how each pattern piece is meshed before the solver
-- runs) changed from engine 1 (unconstrained Delaunay) to engine 2
-- (constrained Delaunay), which changes drapes. A mesh is now stored per
-- owner, pattern hash, solver version and engine version, so a fresh drape
-- by engine 2 never overwrites or is confused with an engine-1 mesh.
--
-- Every existing row was draped by engine 1 and keeps its file and path
-- (<owner>/meshes/<hash>-s<solver>.flpm); engine 2 and later store at
-- <hash>-s<solver>-e<engine>.flpm. The API still finds an engine-1 mesh
-- for a design that has one (the stored mesh is the source of truth,
-- docs/decisions.md 16 Nov, rule 2). Additive: no row changes, and a
-- client that sends no engine is treated as engine 1.

alter table public.pattern_meshes
  add column engine_version integer not null default 1 check (engine_version between 1 and 999);

alter table public.pattern_meshes drop constraint pattern_meshes_pkey;
alter table public.pattern_meshes
  add constraint pattern_meshes_pkey primary key (owner_id, pattern_hash, solver_version, engine_version);
