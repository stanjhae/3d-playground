begin;
create extension if not exists pgtap with schema extensions;

update public.vote_rules set min_account_age = interval '0';

select plan(6);

insert into auth.users (id, email) values
  ('eeeeeeee-7777-4777-8777-777777777771', 'yours-owner@example.test'),
  ('eeeeeeee-7777-4777-8777-777777777772', 'yours-other@example.test');

create temp table t (name text primary key, value text);

-- The owner's design in Vote with a vote, one link-only, one still missing
-- a picture, and someone else's.
do $$
declare
  owner uuid := 'eeeeeeee-7777-4777-8777-777777777771';
  other uuid := 'eeeeeeee-7777-4777-8777-777777777772';
  v public.design_versions;
  kind text;
begin
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('1', 64), 'Listed tee');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'listed', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public');

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('2', 64), 'Link tee');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'link', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'link');

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('3', 64), 'No back');
  foreach kind in array array['view_front', 'view_three_quarter'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'partial', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public');

  v := public.flp_create_design(other, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64), 'Not yours');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, other, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'other', slug from public.flp_publish_version(other, v.design_id, 1, 'Bo', null, 'public');
end;
$$;

select public.flp_cast_vote('eeeeeeee-7777-4777-8777-777777777772', (select value from t where name = 'listed'));

select set_eq(
  $$ select slug from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') $$,
  $$ select value from t where name in ('listed', 'link', 'partial') $$,
  'the row lists every live design of the viewer''s, listed or not, and no one else''s'
);

select results_eq(
  $$ select listed, ready, vote_count from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'listed') $$,
  $$ values (true, true, 1) $$,
  'a design in Vote says so, with its counted votes'
);

select results_eq(
  $$ select listed, ready from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'link') $$,
  $$ values (false, true) $$,
  'a link-only design says it is not listed'
);

select results_eq(
  $$ select listed, ready from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'partial') $$,
  $$ values (true, false) $$,
  'a design still missing a picture says it is not ready'
);

select is_empty(
  $$ select 1 from public.flp_own_feed(null) $$,
  'no viewer, no row'
);

select ok(
  not has_function_privilege('anon', 'public.flp_own_feed(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_own_feed(uuid, text)', 'execute'),
  'only the server can read it'
);

select * from finish();
rollback;
