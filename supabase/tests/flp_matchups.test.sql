begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

-- 20261206090000_flp_matchups.sql: two live designs head to head under a
-- short link; one pick per account, never your own design, server only.
insert into auth.users (id, email, created_at) values
  ('d0d0d0d0-5555-4555-8555-000000000001', 'matchup-owner-a@example.test', now() - interval '90 days'),
  ('d0d0d0d0-5555-4555-8555-000000000002', 'matchup-owner-b@example.test', now() - interval '90 days'),
  ('d0d0d0d0-5555-4555-8555-000000000003', 'matchup-creator@example.test', now()),
  ('d0d0d0d0-5555-4555-8555-000000000004', 'matchup-voter@example.test', now());

create temp table t (name text primary key, value text);

do $$
declare
  owner uuid;
  v public.design_versions;
  kind text;
  label text;
begin
  foreach label in array array['a', 'b'] loop
    owner := case label when 'a' then 'd0d0d0d0-5555-4555-8555-000000000001'::uuid else 'd0d0d0d0-5555-4555-8555-000000000002'::uuid end;
    v := public.flp_create_design(owner, gen_random_uuid(),
      '{"schemaVersion":2,"template":{"id":"tee-crew-short","version":5}}'::jsonb, 'sha256:' || repeat('c', 64), 'Matchup tee ' || label);
    foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
      insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
      values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('d', 64));
    end loop;
    insert into t values ('slug_' || label, (public.flp_publish_version(owner, v.design_id, 1)).slug);
    insert into t values ('design_' || label, v.design_id::text);
  end loop;
end;
$$;

create function pg_temp.v(p_name text) returns text language sql as $$ select value from t where name = p_name $$;

-- Locked down: RLS on, no table or function reachable outside the server.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.matchups'::regclass)
    and (select relrowsecurity from pg_class where oid = 'public.matchup_picks'::regclass),
  'matchups and picks have row level security'
);

select ok(
  not has_table_privilege('anon', 'public.matchups', 'select')
    and not has_table_privilege('authenticated', 'public.matchups', 'select')
    and not has_table_privilege('authenticated', 'public.matchups', 'insert')
    and not has_table_privilege('anon', 'public.matchup_picks', 'select')
    and not has_table_privilege('authenticated', 'public.matchup_picks', 'select')
    and not has_table_privilege('authenticated', 'public.matchup_picks', 'insert'),
  'no signed-out or signed-in account reads or writes matchups or picks directly'
);

select ok(
  not has_function_privilege('anon', 'public.flp_create_matchup(uuid, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_create_matchup(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.flp_matchup_state(text, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_matchup_state(text, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.flp_pick_matchup(uuid, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_pick_matchup(uuid, text, text)', 'execute')
    and has_function_privilege('service_role', 'public.flp_pick_matchup(uuid, text, text)', 'execute'),
  'only the server creates, reads and picks'
);

insert into t values ('m', (public.flp_create_matchup('d0d0d0d0-5555-4555-8555-000000000003', pg_temp.v('slug_a'), pg_temp.v('slug_b'))).slug);

select matches(pg_temp.v('m'), '^[abcdefghjkmnpqrstuvwxyz23456789]{8}$', 'a matchup gets a short slug without look-alike characters');

select results_eq(
  format($$ select slug_a, slug_b from public.matchups where slug = %L $$, pg_temp.v('m')),
  format($$ values (%L, %L) $$, pg_temp.v('slug_a'), pg_temp.v('slug_b')),
  'the creator''s order is kept'
);

select is(
  (public.flp_create_matchup('d0d0d0d0-5555-4555-8555-000000000003', pg_temp.v('slug_b'), pg_temp.v('slug_a'))).slug,
  pg_temp.v('m'),
  'the same two designs from the same account give back the same link'
);

select isnt(
  (public.flp_create_matchup('d0d0d0d0-5555-4555-8555-000000000004', pg_temp.v('slug_a'), pg_temp.v('slug_b'))).slug,
  pg_temp.v('m'),
  'another account gets a link of its own'
);

select throws_ok(
  format($$ select public.flp_create_matchup('d0d0d0d0-5555-4555-8555-000000000003', %L, %L) $$, pg_temp.v('slug_a'), pg_temp.v('slug_a')),
  'FL422',
  'choose two different designs',
  'a design can''t face itself'
);

select throws_ok(
  format($$ select public.flp_create_matchup('d0d0d0d0-5555-4555-8555-000000000003', %L, 'zzzzzzzzzzzzzzzz') $$, pg_temp.v('slug_a')),
  'FL404',
  'both designs must be published',
  'both designs must be live'
);

select results_eq(
  format($$ select live_a, live_b, picks_a, picks_b, picked from public.flp_matchup_state(%L, 'd0d0d0d0-5555-4555-8555-000000000004') $$, pg_temp.v('m')),
  $$ values (true, true, 0, 0, null::text) $$,
  'a new matchup has no picks'
);

select results_eq(
  format($$ select picks_a, picks_b, picked from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000004', %L, %L) $$, pg_temp.v('m'), pg_temp.v('slug_b')),
  format($$ values (0, 1, %L::text) $$, pg_temp.v('slug_b')),
  'a pick counts at once, even from a new account'
);

select results_eq(
  format($$ select picks_a, picks_b, picked from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000004', %L, %L) $$, pg_temp.v('m'), pg_temp.v('slug_a')),
  format($$ values (0, 1, %L::text) $$, pg_temp.v('slug_b')),
  'a second pick from the same account changes nothing'
);

select results_eq(
  format($$ select picks_a, picks_b from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000002', %L, %L) $$, pg_temp.v('m'), pg_temp.v('slug_a')),
  $$ values (1, 1) $$,
  'an owner can pick the other design'
);

select throws_ok(
  format($$ select * from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000001', %L, %L) $$, pg_temp.v('m'), pg_temp.v('slug_a')),
  'FL409',
  'you cannot pick your own design',
  'an owner can''t pick their own design'
);

select throws_ok(
  format($$ insert into public.matchup_picks (matchup_slug, voter_id, chosen_slug) values (%L, 'd0d0d0d0-5555-4555-8555-000000000003', 'zzzzzzzzzzzzzzzz') $$, pg_temp.v('m')),
  'FL422',
  'pick one of the two designs',
  'a pick names one of the two designs, whatever writes it'
);

select throws_ok(
  $$ select * from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000003', 'nnnnnnnn', 'zzzzzzzzzzzzzzzz') $$,
  'FL404',
  'matchup not found',
  'an unknown matchup can''t be picked'
);

select results_eq(
  format($$ select own_a, own_b from public.flp_matchup_state(%L, 'd0d0d0d0-5555-4555-8555-000000000001') $$, pg_temp.v('m')),
  $$ values (true, false) $$,
  'the state says which side is the viewer''s own'
);

select results_eq(
  format($$ select own_a, own_b, picked from public.flp_matchup_state(%L, null) $$, pg_temp.v('m')),
  $$ values (false, false, null::text) $$,
  'signed out, nothing is the viewer''s'
);

-- Unpublished: the matchup still opens, says so, and takes no more picks.
select public.flp_revoke_publication('d0d0d0d0-5555-4555-8555-000000000002', pg_temp.v('design_b')::uuid);

select results_eq(
  format($$ select live_a, live_b, picks_a, picks_b from public.flp_matchup_state(%L, null) $$, pg_temp.v('m')),
  $$ values (true, false, 1, 1) $$,
  'an unpublished design shows as gone and the picks are kept'
);

select throws_ok(
  format($$ select * from public.flp_pick_matchup('d0d0d0d0-5555-4555-8555-000000000003', %L, %L) $$, pg_temp.v('m'), pg_temp.v('slug_a')),
  'FL410',
  'this matchup has ended',
  'no picks once a design is gone'
);

-- Accounts go: the voter's pick with it; the creator's matchups with them.
delete from auth.users where id = 'd0d0d0d0-5555-4555-8555-000000000004';

select results_eq(
  format($$ select count(*)::integer from public.matchup_picks where matchup_slug = %L $$, pg_temp.v('m')),
  $$ values (1) $$,
  'a deleted account takes its pick with it'
);

delete from auth.users where id = 'd0d0d0d0-5555-4555-8555-000000000003';

select is_empty(
  format($$ select 1 from public.matchups where slug = %L $$, pg_temp.v('m')),
  'a deleted creator takes their matchups with them'
);

select * from finish();
rollback;
