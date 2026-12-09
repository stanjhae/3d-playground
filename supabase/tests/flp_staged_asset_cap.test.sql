begin;
create extension if not exists pgtap with schema extensions;

-- 20261210171000_flp_staged_asset_cap: abandoned staged uploads are capped.

select plan(4);

insert into auth.users (id, email) values
  ('dddddddd-6666-4666-8666-666666666661', 'staged-cap@example.test'),
  ('dddddddd-6666-4666-8666-666666666662', 'staged-cap-other@example.test');

-- 39 reservations from today and one from two days ago.
insert into public.assets (id, owner_id, created_at)
select 'asset_capped' || lpad(n::text, 4, '0'), 'dddddddd-6666-4666-8666-666666666661',
  case when n = 1 then now() - interval '2 days' else now() end
from generate_series(1, 40) n;

select lives_ok(
  $$ insert into public.assets (id, owner_id) values ('asset_capped9998', 'dddddddd-6666-4666-8666-666666666661') $$,
  'a reservation older than a day does not count toward the 40'
);

select throws_ok(
  $$ insert into public.assets (id, owner_id) values ('asset_capped9999', 'dddddddd-6666-4666-8666-666666666661') $$,
  'FL429',
  null,
  'the 41st staged reservation in a day is refused'
);

select lives_ok(
  $$ insert into public.assets (id, owner_id) values ('asset_othercap01', 'dddddddd-6666-4666-8666-666666666662') $$,
  'another account is not affected'
);

select ok(
  not has_function_privilege('authenticated', 'public.flp_guard_staged_assets()', 'execute'),
  'the guard is not callable by clients'
);

select * from finish();
rollback;
