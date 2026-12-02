begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('aaaaaaaa-9999-4999-8999-999999999999', 'names-owner@example.test'),
  ('bbbbbbbb-8888-4888-8888-888888888888', 'names-other@example.test');

create temp table ids (name text primary key, id uuid);

insert into ids
select 'design', design_id from public.flp_create_design(
  'aaaaaaaa-9999-4999-8999-999999999999', gen_random_uuid(),
  '{"schemaVersion":2}', 'sha256:' || repeat('a', 64), 'Named'
);

select is(
  (select label from public.flp_name_version(
    'aaaaaaaa-9999-4999-8999-999999999999', (select id from ids), 1, '  Before the big print  '
  )),
  'Before the big print',
  'the owner names a version (trimmed)'
);

select is(
  (select head_seq from public.designs where id = (select id from ids)),
  1,
  'naming adds no version'
);

select is(
  (select label from public.flp_name_version(
    'aaaaaaaa-9999-4999-8999-999999999999', (select id from ids), 1, '   '
  )),
  null,
  'a blank name takes the name off'
);

select throws_ok(
  format(
    $$ select public.flp_name_version('bbbbbbbb-8888-4888-8888-888888888888', %L, 1, 'Theirs') $$,
    (select id from ids)
  ),
  'FL404', null,
  'another owner cannot name it'
);

select throws_ok(
  format(
    $$ select public.flp_name_version('aaaaaaaa-9999-4999-8999-999999999999', %L, 99, 'Nope') $$,
    (select id from ids)
  ),
  'FL404', null,
  'a version that does not exist is not found'
);

select throws_ok(
  format(
    $$ select public.flp_name_version('aaaaaaaa-9999-4999-8999-999999999999', %L, 1, %L) $$,
    (select id from ids), repeat('x', 61)
  ),
  'FL422', null,
  'a name over 60 characters is refused'
);

select throws_ok(
  format(
    $$ update public.design_versions set label = 'Sneaky' where design_id = %L $$,
    (select id from ids)
  ),
  'FL422', null,
  'a direct update is still refused'
);

select throws_ok(
  format(
    $$ select set_config('flp.allow_version_label', 'on', true);
       update public.design_versions set content = '{"schemaVersion":2,"x":1}' where design_id = %L $$,
    (select id from ids)
  ),
  'FL422', null,
  'the naming flag lets only the name change'
);

select * from finish();
rollback;
