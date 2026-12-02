begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

-- 20261204120000_flp_mood_boards.sql: one private board per design, read
-- only by its owner, written only through flp_save_mood_board, never
-- published or remixed, and its images are never swept as orphans.
insert into auth.users (id, email) values
  ('b0a4d000-1111-4111-8111-000000000001', 'board-owner@example.test'),
  ('b0a4d000-1111-4111-8111-000000000002', 'board-other@example.test');

insert into public.assets (id, owner_id) values
  ('asset_board_mine_0001', 'b0a4d000-1111-4111-8111-000000000001'),
  ('asset_board_staged_01', 'b0a4d000-1111-4111-8111-000000000001'),
  ('asset_board_theirs_01', 'b0a4d000-1111-4111-8111-000000000002');

update public.assets set status = 'ready', mime_type = 'image/png', byte_size = 100,
  width = 10, height = 10, sha256 = repeat('a', 64),
  storage_path = owner_id::text || '/' || id || '/normalized'
where id in ('asset_board_mine_0001', 'asset_board_theirs_01');

create temp table ids (name text primary key, id uuid);
-- Read again below as a signed-in account.
grant select on ids to authenticated;

insert into ids
select 'design', design_id from public.flp_create_design(
  'b0a4d000-1111-4111-8111-000000000001', gen_random_uuid(),
  '{"schemaVersion":2}', 'sha256:' || repeat('b', 64), 'Board'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.design_mood_boards'::regclass),
  'boards have row level security'
);

select ok(
  not has_table_privilege('anon', 'public.design_mood_boards', 'select')
    and not has_table_privilege('authenticated', 'public.design_mood_boards', 'insert')
    and not has_table_privilege('authenticated', 'public.design_mood_boards', 'update')
    and not has_table_privilege('authenticated', 'public.design_mood_boards', 'delete'),
  'signed out reads nothing; signed in cannot write directly'
);

select ok(
  not has_function_privilege('anon', 'public.flp_save_mood_board(uuid, uuid, integer, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_save_mood_board(uuid, uuid, integer, jsonb)', 'execute'),
  'only the server saves boards'
);

select is(
  (select revision from public.flp_save_mood_board(
    'b0a4d000-1111-4111-8111-000000000001', (select id from ids), 0,
    '{"items":[{"id":"i1","kind":"image","assetId":"asset_board_mine_0001","aspect":1,"x":10,"y":10,"w":200},{"id":"s1","kind":"swatch","color":"#c4a15a","x":0,"y":0}]}'
  )),
  1,
  'the first save makes revision 1'
);

select is(
  (select revision from public.flp_save_mood_board(
    'b0a4d000-1111-4111-8111-000000000001', (select id from ids), 1,
    '{"items":[{"id":"i1","kind":"image","assetId":"asset_board_mine_0001","aspect":1,"x":20,"y":10,"w":200}]}'
  )),
  2,
  'the next save on the latest revision moves it on'
);

select throws_ok(
  format(
    $$ select public.flp_save_mood_board('b0a4d000-1111-4111-8111-000000000001', %L, 1, '{"items":[]}') $$,
    (select id from ids)
  ),
  'FL409', 'The mood board changed elsewhere',
  'a save on a stale revision is a conflict, never last-writer-wins'
);

select throws_ok(
  format(
    $$ select public.flp_save_mood_board('b0a4d000-1111-4111-8111-000000000002', %L, 2, '{"items":[]}') $$,
    (select id from ids)
  ),
  'FL404', null,
  'another account cannot save on the board'
);

select throws_ok(
  format(
    $$ select public.flp_save_mood_board('b0a4d000-1111-4111-8111-000000000001', %L, 2,
       '{"items":[{"id":"i2","kind":"image","assetId":"asset_board_theirs_01","aspect":1,"x":0,"y":0,"w":100}]}') $$,
    (select id from ids)
  ),
  'FL422', 'An image on the board is not one of your uploads',
  'someone else''s upload cannot be pinned'
);

select throws_ok(
  format(
    $$ select public.flp_save_mood_board('b0a4d000-1111-4111-8111-000000000001', %L, 2,
       '{"items":[{"id":"i2","kind":"image","assetId":"asset_board_staged_01","aspect":1,"x":0,"y":0,"w":100}]}') $$,
    (select id from ids)
  ),
  'FL422', 'An image on the board is not one of your uploads',
  'an upload that is not finished cannot be pinned'
);

select throws_ok(
  format(
    $$ select public.flp_save_mood_board('b0a4d000-1111-4111-8111-000000000001', %L, 2,
       jsonb_build_object('items', jsonb_build_array(jsonb_build_object('id', 'n1', 'kind', 'note', 'text', repeat('x', 40000))))) $$,
    (select id from ids)
  ),
  'FL413', 'The mood board is too large',
  'a board is capped at 32 KB'
);

-- An upload kept only on the board is in use, not an orphan.
select ok(
  not exists (select 1 from public.flp_orphan_assets(interval '0 seconds') where id = 'asset_board_mine_0001'),
  'an upload on a mood board is not listed as an orphan'
);

select ok(
  exists (select 1 from public.flp_orphan_assets(interval '0 seconds') where id = 'asset_board_theirs_01'),
  'an upload on no design and no board still is'
);

-- Owner-only reads through RLS.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0a4d000-1111-4111-8111-000000000002","role":"authenticated"}', true);

select is(
  (select count(*)::integer from public.design_mood_boards),
  0,
  'another account sees no board'
);

select set_config('request.jwt.claims', '{"sub":"b0a4d000-1111-4111-8111-000000000001","role":"authenticated"}', true);

select is(
  (select revision from public.design_mood_boards where design_id = (select id from ids)),
  2,
  'the owner reads their own board'
);

select throws_ok(
  format($$ update public.design_mood_boards set content = '{"items":[]}' where design_id = %L $$, (select id from ids)),
  '42501', null,
  'the owner cannot write the row directly'
);

reset role;

-- The board goes with its design.
select public.flp_delete_design('b0a4d000-1111-4111-8111-000000000001', (select id from ids));

select is(
  (select count(*)::integer from public.design_mood_boards where design_id = (select id from ids)),
  0,
  'deleting the design deletes its board'
);

select * from finish();
rollback;
