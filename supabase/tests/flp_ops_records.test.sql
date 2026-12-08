begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, email, created_at) values
  ('b1b1b1b1-1111-4111-8111-111111111111', 'ops-designer@example.test', now() - interval '3 days'),
  ('b2b2b2b2-2222-4222-8222-222222222222', 'ops-admin@example.test', now() - interval '3 days');
insert into public.admins (user_id, note) values ('b2b2b2b2-2222-4222-8222-222222222222', 'test');

create temp table t (name text primary key, value text);

do $$
declare
  designer uuid := 'b1b1b1b1-1111-4111-8111-111111111111';
  v public.design_versions;
begin
  v := public.flp_create_design(designer, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('e', 64), 'Ops tee');
  insert into t values ('kept', v.design_id::text);
  perform public.flp_publish_version(designer, v.design_id, 1);
  v := public.flp_create_design(designer, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('e', 64), 'Ops gone');
  insert into t values ('gone', v.design_id::text);
end;
$$;

-- ---------------------------------------------------------------------------
-- Nobody in the browser reaches any of it
-- ---------------------------------------------------------------------------

select ok(not has_table_privilege('authenticated', 'public.ops_refusals', 'select'), 'a signed-in account cannot read refusals');
select ok(not has_table_privilege('service_role', 'public.ops_refusals', 'insert'), 'refusals are written only through the function');
select ok(not has_table_privilege('authenticated', 'public.deletions', 'select'), 'a signed-in account cannot read deletions');
select ok(not has_table_privilege('service_role', 'public.deletions', 'update'), 'deletion records are never changed');
select ok(not has_table_privilege('service_role', 'public.deletions', 'delete'), 'deletion records are never removed');
select ok(not has_table_privilege('authenticated', 'public.ops_counter_snapshots', 'select'), 'a signed-in account cannot read counter snapshots');
select ok(not has_table_privilege('service_role', 'public.ops_counter_snapshots', 'update'), 'a snapshot is never rewritten');
select ok(not has_function_privilege('authenticated', 'public.flp_record_refusal(text, text, uuid, text)', 'execute'), 'only the server counts refusals');
select ok(not has_function_privilege('anon', 'public.flp_record_refusal(text, text, uuid, text)', 'execute'), 'a visitor cannot count refusals');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_refusals(timestamptz, timestamptz)', 'execute'), 'the refusals view is service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_daily(date, date)', 'execute'), 'the daily trends are service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_account_footprint(uuid)', 'execute'), 'the account footprint is service role only');

-- ---------------------------------------------------------------------------
-- Refusals
-- ---------------------------------------------------------------------------

select public.flp_record_refusal('rate_limited', 'save', 'b1b1b1b1-1111-4111-8111-111111111111');
select public.flp_record_refusal('rate_limited', 'save', 'b1b1b1b1-1111-4111-8111-111111111111');
select public.flp_record_refusal('rate_limited', 'opsbucket', null, 'ip:ops-hash-0001');

select is(
  (select count from public.ops_refusals where bucket = 'save' and owner_id = 'b1b1b1b1-1111-4111-8111-111111111111'),
  2, 'refusals by one account in a day add up in one row'
);
select is(
  (select subject from public.ops_refusals where bucket = 'opsbucket'),
  'ip:ops-hash-0001', 'a signed-out caller is counted by the limiter''s hash'
);
select throws_ok(
  $$ select public.flp_record_refusal('banned', 'save') $$,
  '23514', null, 'only known kinds are counted'
);
select ok(
  (public.flp_admin_refusals(now() - interval '1 day', now() + interval '1 day') -> 'topAccounts') @> '[{"email": "ops-designer@example.test", "count": 2}]',
  'the refusals view names the accounts that hit limits'
);

-- ---------------------------------------------------------------------------
-- Deletions
-- ---------------------------------------------------------------------------

select public.flp_delete_design('b1b1b1b1-1111-4111-8111-111111111111', (select value::uuid from t where name = 'gone'));

select is(
  (select count(*)::int from public.deletions where kind = 'design' and owner_id = 'b1b1b1b1-1111-4111-8111-111111111111'),
  1, 'deleting a design leaves a record'
);
select is(
  (select detail ->> 'wasPublished' from public.deletions where kind = 'design' and owner_id = 'b1b1b1b1-1111-4111-8111-111111111111'),
  'false', 'the record says whether it was live'
);
select is(
  (public.flp_account_footprint('b1b1b1b1-1111-4111-8111-111111111111') ->> 'designs')::int,
  1, 'the footprint counts what an account holds'
);
select is(
  (public.flp_account_footprint('b1b1b1b1-1111-4111-8111-111111111111') ->> 'accountAgeDays')::int,
  3, 'the footprint says how old the account is'
);
select throws_ok(
  $$ insert into public.deletions (kind, owner_id, by) values ('account', 'b1b1b1b1-1111-4111-8111-111111111111', 'self') $$,
  '23514', null, 'an account record names no one'
);

-- ---------------------------------------------------------------------------
-- Daily trends
-- ---------------------------------------------------------------------------

select is(
  (select sum(designs_created)::int from public.flp_admin_daily(current_date - 1, current_date)),
  (select count(*)::int from public.designs where created_at >= current_date - 1),
  'designs made are counted by day'
);
select is(
  (select count(*)::int from public.flp_admin_daily(current_date - 6, current_date)),
  7, 'every day in the range has a row, even an empty one'
);
select ok(
  (select signups from public.flp_admin_daily((now() - interval '3 days')::date, (now() - interval '3 days')::date))
    = (select count(*)::int from auth.users u
       where (u.created_at at time zone 'utc')::date = (now() - interval '3 days')::date
         and not exists (select 1 from public.admins a where a.user_id = u.id)),
  'sign-ups leave admins out'
);

-- An account's own refusal rows go with it; its design records keep no name.
insert into t select 'deletion', id::text from public.deletions where kind = 'design' and owner_id = 'b1b1b1b1-1111-4111-8111-111111111111';
delete from auth.users where id = 'b1b1b1b1-1111-4111-8111-111111111111';
select is((select count(*)::int from public.ops_refusals where bucket = 'save' and subject = 'b1b1b1b1-1111-4111-8111-111111111111'), 0, 'refusal rows go with the account');
select is((select owner_id from public.deletions where id = (select value::bigint from t where name = 'deletion')), null, 'design records stay, without the owner');

select * from finish();
rollback;
