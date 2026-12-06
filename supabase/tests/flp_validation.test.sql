begin;
create extension if not exists pgtap with schema extensions;

select plan(33);

-- A designer (publishes), a voter (votes and answers on the designer's
-- tee), and an admin, who the numbers leave out. Both signed up on Monday 6 Jan 2020, a
-- week no other test account is in.
insert into auth.users (id, email, created_at) values
  ('f1f1f1f1-1111-4111-8111-111111111111', 'val-designer@example.test', '2020-01-06 10:00+00'),
  ('f2f2f2f2-2222-4222-8222-222222222222', 'val-voter@example.test', '2020-01-06 10:00+00'),
  ('f3f3f3f3-3333-4333-8333-333333333333', 'val-admin@example.test', '2020-01-06 10:00+00');

insert into public.admins (user_id, note) values ('f3f3f3f3-3333-4333-8333-333333333333', 'test');

create temp table t (name text primary key, value text);
grant select on t to anon, authenticated;

do $$
declare
  designer uuid := 'f1f1f1f1-1111-4111-8111-111111111111';
  admin_id uuid := 'f3f3f3f3-3333-4333-8333-333333333333';
  v public.design_versions;
begin
  v := public.flp_create_design(designer, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('e', 64), 'Validation tee');
  insert into t values ('slug', (public.flp_publish_version(designer, v.design_id, 1)).slug);

  -- The admin's own design must not count anywhere.
  perform public.flp_create_design(admin_id, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('e', 64), 'Admin tee');
end;
$$;

-- The voter votes two days after signing up (so came back within 7 days),
-- and answers "Would you wear it?" with a note.
insert into public.publication_votes (slug, voter_id, created_at)
select value, 'f2f2f2f2-2222-4222-8222-222222222222', '2020-01-08 12:00+00' from t where name = 'slug';

insert into public.publication_feedback (slug, voter_id, version_seq, would_wear, price_band, tags, note, updated_at)
select value, 'f2f2f2f2-2222-4222-8222-222222222222', 1, true, 'skip', '{fit,colour}', 'Love the colour', '2020-01-08 12:00+00'
from t where name = 'slug';

-- ---------------------------------------------------------------------------
-- app_feedback: who can write and read
-- ---------------------------------------------------------------------------

select ok(not has_table_privilege('anon', 'public.app_feedback', 'select'), 'a visitor cannot read feedback');
select ok(not has_table_privilege('authenticated', 'public.app_feedback', 'select'), 'a signed-in account cannot read feedback');
select ok(not has_table_privilege('authenticated', 'public.app_feedback', 'update'), 'nobody in the browser edits feedback');
select ok(not has_table_privilege('authenticated', 'public.app_feedback', 'delete'), 'nobody in the browser deletes feedback');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f1f1f1f1-1111-4111-8111-111111111111","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.app_feedback (account_id, rating, message, contact_ok, route, garment, viewport_width, viewport_height)
     values ('f1f1f1f1-1111-4111-8111-111111111111', 4, 'The fabric picker is great', true, '/create', 'tee', 1366, 768) $$,
  'a signed-in account sends feedback as itself'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f2f2f2f2-2222-4222-8222-222222222222', 1, '/create') $$,
  '42501',
  null,
  'nobody sends feedback as someone else'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values (null, 1, '/create') $$,
  '42501',
  null,
  'a signed-in account cannot send it without its id'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route, created_at)
     values ('f1f1f1f1-1111-4111-8111-111111111111', 3, '/create', now() - interval '1 year') $$,
  '42501',
  null,
  'the sender cannot choose the time'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f1f1f1f1-1111-4111-8111-111111111111', 6, '/create') $$,
  '23514',
  null,
  'the rating is 1 to 5'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f1f1f1f1-1111-4111-8111-111111111111', 3, 'https://example.com/?email=a@b') $$,
  '23514',
  null,
  'the page is a route, never a full address'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, message, route) values ('f1f1f1f1-1111-4111-8111-111111111111', 3, '   ', '/create') $$,
  '23514',
  null,
  'a message is either absent or has words'
);

select throws_ok(
  $$ select * from public.flp_admin_app_feedback() $$,
  '42501',
  null,
  'a signed-in account cannot call the admin reads'
);

-- Four more fit in the hour (five in all), the sixth is refused.
select lives_ok(
  $$ insert into public.app_feedback (account_id, rating, route)
     select 'f1f1f1f1-1111-4111-8111-111111111111', 3, '/studio' from generate_series(1, 4) $$,
  'up to five answers an hour'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f1f1f1f1-1111-4111-8111-111111111111', 3, '/studio') $$,
  'PT429',
  null,
  'the sixth answer in an hour is refused (HTTP 429)'
);

select set_config('request.jwt.claims', '{"sub":"f2f2f2f2-2222-4222-8222-222222222222","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.app_feedback (account_id, rating, message, route)
     values ('f2f2f2f2-2222-4222-8222-222222222222', 2, 'Where is the save button?', '/s/:slug') $$,
  'another account still can: the limit is per account'
);

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select lives_ok(
  $$ insert into public.app_feedback (rating, message, route, viewport_width, viewport_height) values (5, 'Lovely', '/', 375, 812) $$,
  'a signed-out visitor sends feedback without an account'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f2f2f2f2-2222-4222-8222-222222222222', 1, '/') $$,
  '42501',
  null,
  'a signed-out visitor cannot send it as an account'
);

select throws_ok(
  $$ insert into public.app_feedback (rating, contact_ok, route) values (1, true, '/') $$,
  '42501',
  null,
  'a signed-out visitor cannot ask to be emailed (there is no address)'
);

reset role;

-- ---------------------------------------------------------------------------
-- The admin reads
-- ---------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.flp_admin_funnel(timestamptz, timestamptz)', 'execute'), 'a visitor cannot read the funnel');
select ok(not has_function_privilege('authenticated', 'public.flp_admin_cohorts(timestamptz, timestamptz)', 'execute'), 'a signed-in account cannot read cohorts');
select ok(has_function_privilege('service_role', 'public.flp_admin_funnel(timestamptz, timestamptz)', 'execute'), 'the admin server can');

select results_eq(
  $$ select step, accounts from public.flp_admin_funnel('2020-01-06', '2020-01-07') order by ord $$,
  $$ values ('signed_up', 2), ('created_design', 1), ('published', 1), ('received_vote', 1),
            ('voted', 1), ('answered_wear', 1), ('sent_feedback', 2) $$,
  'the funnel counts the week''s accounts at each step, without the admin'
);

select is(
  (select accounts from public.flp_admin_funnel('2020-01-07', '2020-01-08') where step = 'signed_up'),
  0,
  'the range picks accounts by sign-up date'
);

select results_eq(
  $$ select week_start, signups, created_design, published, returned_7d, complete from public.flp_admin_cohorts('2020-01-06', '2020-01-07') $$,
  $$ values ('2020-01-06'::date, 2, 1, 1, 1, true) $$,
  'one weekly cohort: the voter came back two days later, the designer only today'
);

select results_eq(
  $$ select status, answers, would_wear, top_tags, notes from public.flp_admin_wear_by_design('2020-01-08', '2020-01-09') $$,
  $$ values ('published'::text, 1, 1, '{colour,fit}'::text[], 1) $$,
  '"Would you wear it?" per design, with its top tags'
);

select is(
  (select count(*)::integer from public.flp_admin_wear_by_design('2020-01-09', '2020-01-10')),
  0,
  'answers outside the range are left out'
);

select results_eq(
  $$ select tag, would_wear, answers from public.flp_admin_wear_tags('2020-01-08', '2020-01-09') order by tag $$,
  $$ values ('colour'::text, true, 1), ('fit'::text, true, 1) $$,
  'tags, split by the answer they came with'
);

select results_eq(
  $$ select note, would_wear from public.flp_admin_wear_notes('2020-01-08', '2020-01-09', 10) $$,
  $$ values ('Love the colour'::text, true) $$,
  'the latest notes'
);

select results_eq(
  $$ select rating::integer, message, contact_email, garment, viewport_width from public.flp_admin_app_feedback(now() - interval '1 minute', null, 1000)
     where account_id in ('f1f1f1f1-1111-4111-8111-111111111111', 'f2f2f2f2-2222-4222-8222-222222222222') and message is not null
     order by rating $$,
  $$ values (2, 'Where is the save button?'::text, null::text, null::text, null::integer),
            (4, 'The fabric picker is great'::text, 'val-designer@example.test'::text, 'tee'::text, 1366) $$,
  'in-app feedback, with the email only when the sender asked to be emailed back'
);

select is(
  (select count(*)::integer from public.flp_admin_app_feedback(now() - interval '1 minute', null, 1000) where account_id is null and message = 'Lovely'),
  1,
  'signed-out feedback reaches the admin too'
);

select is(
  (select count(*)::integer from public.flp_admin_app_feedback_ratings(now() - interval '1 minute', null)),
  5,
  'the rating spread has all five ratings, even empty ones'
);

select ok(
  (select answers from public.flp_admin_app_feedback_ratings(now() - interval '1 minute', null) where rating = 3) >= 4,
  'the spread counts each rating'
);

delete from auth.users where id = 'f1f1f1f1-1111-4111-8111-111111111111';
select is(
  (select count(*)::integer from public.app_feedback where account_id = 'f1f1f1f1-1111-4111-8111-111111111111'),
  0,
  'deleting an account deletes its feedback'
);

select * from finish();
rollback;
