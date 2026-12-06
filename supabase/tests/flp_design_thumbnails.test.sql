begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

-- 20261205090000_flp_design_thumbnails.sql: one private card still per
-- design, read only by its owner, written only through
-- flp_save_design_thumbnail, never moved back to an older version.
insert into auth.users (id, email) values
  ('7b0b0000-1111-4111-8111-000000000001', 'thumb-owner@example.test'),
  ('7b0b0000-1111-4111-8111-000000000002', 'thumb-other@example.test');

create temp table ids (name text primary key, id uuid);
grant select on ids to authenticated;

insert into ids
select 'design', design_id from public.flp_create_design(
  '7b0b0000-1111-4111-8111-000000000001', gen_random_uuid(),
  '{"schemaVersion":2}', 'sha256:' || repeat('b', 64), 'Pictured'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.design_thumbnails'::regclass),
  'thumbnails have row level security'
);

select ok(
  not has_table_privilege('anon', 'public.design_thumbnails', 'select')
    and not has_table_privilege('authenticated', 'public.design_thumbnails', 'insert')
    and not has_function_privilege('authenticated', 'public.flp_save_design_thumbnail(uuid, uuid, integer, text)', 'execute'),
  'only the service role writes thumbnails'
);

select is(
  (select saved from public.flp_save_design_thumbnail(
    '7b0b0000-1111-4111-8111-000000000001', (select id from ids where name = 'design'), 1,
    '7b0b0000-1111-4111-8111-000000000001/' || (select id from ids where name = 'design') || '/thumbs/v1.webp')),
  true,
  'the owner stores a still of a saved version'
);

select throws_ok(
  format($$select * from public.flp_save_design_thumbnail(%L, %L, 1, %L)$$,
    '7b0b0000-1111-4111-8111-000000000002', (select id from ids where name = 'design'),
    '7b0b0000-1111-4111-8111-000000000002/' || (select id from ids where name = 'design') || '/thumbs/v1.webp'),
  'FL404', null, 'nobody else stores one'
);

select throws_ok(
  format($$select * from public.flp_save_design_thumbnail(%L, %L, 1, 'elsewhere/v1.webp')$$,
    '7b0b0000-1111-4111-8111-000000000001', (select id from ids where name = 'design')),
  'FL422', null, 'a still lives only under the design''s own thumbs folder'
);

select throws_ok(
  format($$select * from public.flp_save_design_thumbnail(%L, %L, 5, %L)$$,
    '7b0b0000-1111-4111-8111-000000000001', (select id from ids where name = 'design'),
    '7b0b0000-1111-4111-8111-000000000001/' || (select id from ids where name = 'design') || '/thumbs/v5.webp'),
  'FL404', null, 'only of a version the design has'
);

-- Read as each account.
set local role authenticated;
set local request.jwt.claims = '{"sub":"7b0b0000-1111-4111-8111-000000000002","role":"authenticated"}';
select is((select count(*) from public.design_thumbnails)::int, 0, 'another account sees no still');

set local request.jwt.claims = '{"sub":"7b0b0000-1111-4111-8111-000000000001","role":"authenticated"}';
select is(
  (select version_seq from public.design_thumbnails where design_id = (select id from ids where name = 'design')),
  1,
  'the owner reads their own'
);

select * from finish();
rollback;
