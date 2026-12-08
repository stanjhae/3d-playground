begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

-- A designer who publishes, a voter, and an admin. AI calls in Jan 2020, a
-- month no other test touches.
insert into auth.users (id, email, created_at) values
  ('a1a1a1a1-1111-4111-8111-111111111111', 'ins-designer@example.test', '2020-01-06 10:00+00'),
  ('a2a2a2a2-2222-4222-8222-222222222222', 'ins-voter@example.test', '2020-01-07 10:00+00'),
  ('a3a3a3a3-3333-4333-8333-333333333333', 'ins-admin@example.test', '2020-01-05 10:00+00');

insert into public.profiles (owner_id, display_name) values ('a1a1a1a1-1111-4111-8111-111111111111', 'Insight Designer');
insert into public.admins (user_id, note) values ('a3a3a3a3-3333-4333-8333-333333333333', 'test');

create temp table t (name text primary key, value text);

do $$
declare
  designer uuid := 'a1a1a1a1-1111-4111-8111-111111111111';
  v public.design_versions;
begin
  v := public.flp_create_design(designer, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('e', 64), 'Insight tee');
  insert into t values ('design', v.design_id::text);
  insert into t values ('slug', (public.flp_publish_version(designer, v.design_id, 1)).slug);
end;
$$;

insert into public.publication_votes (slug, voter_id)
select value, 'a2a2a2a2-2222-4222-8222-222222222222' from t where name = 'slug';

insert into public.ai_usage (owner_id, created_at, model, input_tokens, output_tokens, cost_micros, outcome) values
  ('a1a1a1a1-1111-4111-8111-111111111111', '2020-01-10 09:00+00', 'claude-test', 100, 50, 3000, 'answered'),
  ('a1a1a1a1-1111-4111-8111-111111111111', '2020-01-10 10:00+00', 'claude-test', 100, 0, 1000, 'refused'),
  ('a2a2a2a2-2222-4222-8222-222222222222', '2020-01-11 09:00+00', 'claude-other', 10, 10, 500, 'failed');

-- ---------------------------------------------------------------------------
-- Nobody in the browser reaches any of it
-- ---------------------------------------------------------------------------

select ok(not has_table_privilege('anon', 'public.admin_actions', 'select'), 'a visitor cannot read the admin log');
select ok(not has_table_privilege('authenticated', 'public.admin_actions', 'select'), 'a signed-in account cannot read the admin log');
select ok(not has_table_privilege('authenticated', 'public.admin_actions', 'insert'), 'a signed-in account cannot write the admin log');
select ok(not has_table_privilege('service_role', 'public.admin_actions', 'update'), 'nobody changes the admin log');
select ok(not has_table_privilege('service_role', 'public.admin_actions', 'delete'), 'nobody removes from the admin log');
select ok(has_table_privilege('service_role', 'public.admin_actions', 'insert'), 'the admin server writes the log');

select ok(not has_function_privilege('authenticated', 'public.flp_admin_users(text, integer, integer)', 'execute'), 'account search is service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_emails(uuid[])', 'execute'), 'email lookup is service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_user_detail(uuid)', 'execute'), 'account detail is service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_ai_usage(timestamptz, timestamptz)', 'execute'), 'AI spend is service role only');
select ok(not has_function_privilege('authenticated', 'public.flp_revoke_publication_operator(uuid, text)', 'execute'), 'operator unpublish is service role only');
select ok(not has_function_privilege('anon', 'public.flp_admin_users(text, integer, integer)', 'execute'), 'a visitor cannot search accounts');

-- ---------------------------------------------------------------------------
-- The admin log
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ insert into public.admin_actions (action, target_type) values ('ban', 'design') $$,
  '23514', null, 'only known actions are logged'
);

select throws_ok(
  $$ insert into public.admin_actions (action, target_type, detail) values ('export', 'export', '[]') $$,
  '23514', null, 'detail is an object'
);

-- ---------------------------------------------------------------------------
-- Account search and detail
-- ---------------------------------------------------------------------------

select is((select count(*)::int from public.flp_admin_users('ins-', 50, 0)), 3, 'search matches by email');
select is((select email from public.flp_admin_users('insight des', 50, 0)), 'ins-designer@example.test', 'search matches by display name');
select is((select count(*)::int from public.flp_admin_users('ins_', 50, 0)), 0, 'an underscore is matched literally');
select is((select total from public.flp_admin_users('ins-', 1, 1)), 3, 'a page carries the total of all matches');
select is((select email from public.flp_admin_users('ins-', 1, 1)), 'ins-designer@example.test', 'pages go newest first (the second page of one)');
select is((select designs from public.flp_admin_users('ins-designer', 50, 0)), 1, 'each account carries its design count');

select is(
  (select email from public.flp_admin_emails(array['a2a2a2a2-2222-4222-8222-222222222222']::uuid[])),
  'ins-voter@example.test', 'emails come back for the ids asked'
);

select is(public.flp_admin_user_detail('00000000-0000-4000-8000-000000000000'), null, 'no account, no detail');
select is(
  (public.flp_admin_user_detail('a1a1a1a1-1111-4111-8111-111111111111') -> 'usage' ->> 'votesReceived')::int,
  1, 'detail counts votes from others'
);
select is(
  (public.flp_admin_user_detail('a1a1a1a1-1111-4111-8111-111111111111') -> 'usage' ->> 'aiCostMicros')::int,
  4000, 'detail sums the account''s AI cost'
);

-- ---------------------------------------------------------------------------
-- AI spend
-- ---------------------------------------------------------------------------

select is(
  (public.flp_admin_ai_usage('2020-01-01', '2020-02-01') -> 'totals' ->> 'costMicros')::int,
  4500, 'the range totals the cost'
);
select is(
  (public.flp_admin_ai_usage('2020-01-01', '2020-02-01') -> 'totals' ->> 'refused')::int,
  1, 'refusals are counted apart'
);
select is(
  jsonb_array_length(public.flp_admin_ai_usage('2020-01-01', '2020-02-01') -> 'days'),
  2, 'one row per UTC day with calls'
);
select is(
  public.flp_admin_ai_usage('2020-01-01', '2020-02-01') -> 'top' -> 0 ->> 'email',
  'ins-designer@example.test', 'the costliest account comes first'
);

-- ---------------------------------------------------------------------------
-- Operator unpublish names the operator; publishing again clears it
-- ---------------------------------------------------------------------------

select lives_ok(
  $$ select public.flp_revoke_publication_operator((select value::uuid from t where name = 'design'), 'admin: ins-admin@example.test') $$,
  'an operator unpublishes a design'
);
select is(
  (select revoked_by from public.publications where slug = (select value from t where name = 'slug')),
  'admin: ins-admin@example.test', 'the publication names who withdrew it'
);

select public.flp_publish_version('a1a1a1a1-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1);
select is(
  (select revoked_by from public.publications where design_id = (select value::uuid from t where name = 'design')),
  null, 'publishing again clears who withdrew it'
);

select * from finish();
rollback;
