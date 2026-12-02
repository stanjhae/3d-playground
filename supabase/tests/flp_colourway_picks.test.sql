begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

-- 20261203090000_flp_colourway_picks.sql: one favourite colourway per
-- account per publication, never on your own design, server only.
insert into auth.users (id, email, created_at) values
  ('c0c0c0c0-4444-4444-8444-000000000001', 'colourway-owner@example.test', now() - interval '90 days'),
  ('c0c0c0c0-4444-4444-8444-000000000002', 'colourway-voter-1@example.test', now() - interval '60 days'),
  ('c0c0c0c0-4444-4444-8444-000000000003', 'colourway-voter-2@example.test', now() - interval '60 days');

create temp table t (name text primary key, value text);

do $$
declare
  owner uuid := 'c0c0c0c0-4444-4444-8444-000000000001';
  v public.design_versions;
  kind text;
begin
  v := public.flp_create_design(owner, gen_random_uuid(),
    '{"schemaVersion":2,"template":{"id":"tee-crew-short","version":5}}'::jsonb, 'sha256:' || repeat('c', 64), 'Colourway tee');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('d', 64));
  end loop;
  insert into t values ('slug', (public.flp_publish_version(owner, v.design_id, 1)).slug);
end;
$$;

select ok(
  (select relrowsecurity from pg_class where oid = 'public.publication_colourway_picks'::regclass),
  'picks have row level security'
);

select ok(
  not has_table_privilege('anon', 'public.publication_colourway_picks', 'select')
    and not has_table_privilege('authenticated', 'public.publication_colourway_picks', 'select')
    and not has_table_privilege('authenticated', 'public.publication_colourway_picks', 'insert'),
  'no signed-out or signed-in account reads or writes picks directly'
);

select ok(
  not has_function_privilege('anon', 'public.flp_colourway_pick_counts(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_colourway_pick_counts(text)', 'execute'),
  'only the server counts picks'
);

insert into public.publication_colourway_picks (slug, voter_id, colourway_id)
values ((select value from t where name = 'slug'), 'c0c0c0c0-4444-4444-8444-000000000002', 'midnight'),
       ((select value from t where name = 'slug'), 'c0c0c0c0-4444-4444-8444-000000000003', 'midnight');

select results_eq(
  format($$ select colourway_id, picks from public.flp_colourway_pick_counts(%L) $$, (select value from t where name = 'slug')),
  $$ values ('midnight'::text, 2) $$,
  'picks are counted per colourway'
);

select throws_ok(
  format($$ insert into public.publication_colourway_picks (slug, voter_id, colourway_id)
    values (%L, 'c0c0c0c0-4444-4444-8444-000000000002', 'ivory') $$, (select value from t where name = 'slug')),
  '23505',
  null,
  'one pick per account per publication'
);

update public.publication_colourway_picks set colourway_id = 'ivory'
where voter_id = 'c0c0c0c0-4444-4444-8444-000000000002';

select results_eq(
  format($$ select colourway_id, picks from public.flp_colourway_pick_counts(%L) order by 1 $$, (select value from t where name = 'slug')),
  $$ values ('ivory'::text, 1), ('midnight'::text, 1) $$,
  'changing a pick moves it'
);

select throws_ok(
  format($$ insert into public.publication_colourway_picks (slug, voter_id, colourway_id)
    values (%L, 'c0c0c0c0-4444-4444-8444-000000000001', 'ivory') $$, (select value from t where name = 'slug')),
  'FL409',
  'you cannot pick a colourway of your own design',
  'the owner cannot pick on their own design'
);

select throws_ok(
  format($$ insert into public.publication_colourway_picks (slug, voter_id, colourway_id)
    values (%L, 'c0c0c0c0-4444-4444-8444-000000000003', 'not an id') $$, (select value from t where name = 'slug')),
  '23514',
  null,
  'a pick names a well-formed colourway id'
);

delete from auth.users where id = 'c0c0c0c0-4444-4444-8444-000000000003';

select results_eq(
  format($$ select count(*)::integer from public.publication_colourway_picks where slug = %L $$, (select value from t where name = 'slug')),
  $$ values (1) $$,
  'a deleted account takes its pick with it'
);

delete from public.publications where slug = (select value from t where name = 'slug');

select is_empty(
  $$ select 1 from public.publication_colourway_picks where voter_id = 'c0c0c0c0-4444-4444-8444-000000000002' $$,
  'a removed publication takes its picks with it'
);

select * from finish();
rollback;
