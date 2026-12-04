begin;
create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('eeeeeeee-9999-4999-8999-999999999999', 'looks-owner@example.test');

create temp table ids (name text primary key, id uuid);

insert into ids
select 'design', design_id from public.flp_create_design(
  'eeeeeeee-9999-4999-8999-999999999999', gen_random_uuid(),
  '{"schemaVersion":2}', 'sha256:' || repeat('a', 64), 'Worn'
);

create function pg_temp.store_render(p_kind text) returns void
language sql as $$
  insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
  values (
    (select id from ids where name = 'design'), 1, 'eeeeeeee-9999-4999-8999-999999999999',
    p_kind, 'ready', 'p/' || p_kind || '.jpg', repeat('b', 64)
  )
$$;

select lives_ok($$ select pg_temp.store_render('view_front') $$, 'the garment views are stored as before');
select lives_ok($$ select pg_temp.store_render('look_front') $$, 'the front on the figure is stored');
select lives_ok($$ select pg_temp.store_render('look_back') $$, 'the back on the figure is stored');
select lives_ok($$ select pg_temp.store_render('colourway_2') $$, 'a colourway picture is stored');
select lives_ok($$ select pg_temp.store_render('colourway_4') $$, 'the fourth colourway, the most a design has, is stored');

select lives_ok($$ select pg_temp.store_render('colourway_2_back') $$, 'a colourway back picture is stored');

select throws_ok(
  $$ select pg_temp.store_render('colourway_5_back') $$,
  '23514',
  null,
  'a colourway back past the limit is refused'
);

select throws_ok(
  $$ select pg_temp.store_render('colourway_5') $$,
  '23514',
  null,
  'a colourway past the limit is refused'
);

select throws_ok(
  $$ select pg_temp.store_render('look_side') $$,
  '23514',
  null,
  'an unknown kind is still refused'
);

select * from finish();
rollback;
