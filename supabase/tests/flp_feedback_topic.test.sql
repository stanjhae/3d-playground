begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

-- Feedback asked beside a feature (migration 20261211150000_flp_feedback_topic.sql):
-- words with a topic and no rating; the Feedback tab's rows are unchanged.
insert into auth.users (id, email, created_at) values
  ('f4f4f4f4-4444-4444-8444-444444444444', 'topic-sender@example.test', now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f4f4f4f4-4444-4444-8444-444444444444","role":"authenticated"}', true);

select lives_ok(
  $$ insert into public.app_feedback (account_id, rating, message, route, topic)
     values ('f4f4f4f4-4444-4444-8444-444444444444', null, 'Yes, for first drafts', '/studio', 'draw-a-garment') $$,
  'a topic answer is words without a rating'
);

select lives_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f4f4f4f4-4444-4444-8444-444444444444', 4, '/create') $$,
  'the Feedback tab still sends a rating with no topic'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route) values ('f4f4f4f4-4444-4444-8444-444444444444', null, '/create') $$,
  '23514',
  null,
  'without a topic the rating is still required'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, route, topic) values ('f4f4f4f4-4444-4444-8444-444444444444', null, '/studio', 'draw-a-garment') $$,
  '23514',
  null,
  'a topic answer without words is refused'
);

select throws_ok(
  $$ insert into public.app_feedback (account_id, rating, message, route, topic) values ('f4f4f4f4-4444-4444-8444-444444444444', null, 'x', '/studio', 'Draw A Garment!') $$,
  '23514',
  null,
  'a topic is a short id'
);

select throws_ok(
  $$ select * from public.flp_admin_app_feedback(null, null, 10, 'draw-a-garment') $$,
  '42501',
  null,
  'a signed-in account cannot call the admin read'
);

reset role;

select is(
  (select count(*)::integer from public.flp_admin_app_feedback(null, null, 100, 'draw-a-garment') where message = 'Yes, for first drafts'),
  1,
  'the admin read filters to one topic'
);

select is(
  (select count(*)::integer from public.flp_admin_app_feedback(null, null, 1000, 'general') f where f.topic is not null),
  0,
  'general is the Feedback tab only'
);

select * from finish();
rollback;
