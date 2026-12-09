begin;
create extension if not exists pgtap with schema extensions;

-- publications.template_id/template_version (20261210170000_flp_board_perf)
-- follow the published version, so the board never reads version content.

select plan(4);

insert into auth.users (id, email) values
  ('dddddddd-7777-4777-8777-777777777771', 'board-perf-owner@example.test');

create temp table t (name text primary key, value text);

do $$
declare
  owner uuid := 'dddddddd-7777-4777-8777-777777777771';
  v public.design_versions;
begin
  v := public.flp_create_design(owner, gen_random_uuid(),
    '{"schemaVersion":2,"template":{"id":"hoodie","version":1}}', 'sha256:' || repeat('a', 64), 'Stamped');
  insert into t values ('design', v.design_id::text);
  insert into t values ('slug', (public.flp_publish_version(owner, v.design_id, 1)).slug);
  perform public.flp_save_version(owner, v.design_id, 1, gen_random_uuid(),
    '{"schemaVersion":2,"template":{"id":"tee-crew-short","version":4}}', 'sha256:' || repeat('c', 64), 'checkpoint');
end;
$$;

select results_eq(
  $$ select template_id, template_version from public.publications where slug = (select value from t where name = 'slug') $$,
  $$ values ('hoodie'::text, '1'::text) $$,
  'publishing stamps the version''s template on the publication'
);

select public.flp_publish_version(
  'dddddddd-7777-4777-8777-777777777771', (select value::uuid from t where name = 'design'), 2);

select results_eq(
  $$ select template_id, template_version from public.publications where slug = (select value from t where name = 'slug') $$,
  $$ values ('tee-crew-short'::text, '4'::text) $$,
  'publishing a newer version restamps it'
);

select is(
  (select count(*)::integer
   from public.publications p
   join public.design_versions v on v.design_id = p.design_id and v.seq = p.version_seq
   where p.template_id is distinct from v.content -> 'template' ->> 'id'
      or p.template_version is distinct from v.content -> 'template' ->> 'version'),
  0,
  'every live publication matches its version''s template'
);

select ok(
  not has_function_privilege('authenticated', 'public.flp_stamp_publication_template()', 'execute'),
  'the stamping trigger function is not callable by clients'
);

select * from finish();
rollback;
