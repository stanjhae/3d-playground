begin;
create extension if not exists pgtap with schema extensions;

-- A vote counts once its account is a day old; until then it is held.
update public.vote_rules set min_account_age = interval '1 day';

select plan(11);

insert into auth.users (id, email, created_at) values
  ('eeeeeeee-7777-4777-8777-777777777771', 'yours-owner@example.test', now() - interval '30 days'),
  ('eeeeeeee-7777-4777-8777-777777777772', 'yours-other@example.test', now() - interval '30 days'),
  ('eeeeeeee-7777-4777-8777-777777777773', 'yours-new@example.test', now()),
  ('eeeeeeee-7777-4777-8777-777777777774', 'yours-nothing@example.test', now() - interval '30 days');

create temp table t (name text primary key, value text);

-- The owner's design in Vote with a vote, one link-only, one still missing
-- a picture, and someone else's.
do $$
declare
  owner uuid := 'eeeeeeee-7777-4777-8777-777777777771';
  other uuid := 'eeeeeeee-7777-4777-8777-777777777772';
  v public.design_versions;
  kind text;
begin
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('1', 64), 'Listed tee');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'listed', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public');

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('2', 64), 'Link tee');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'link', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'link');

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('3', 64), 'No back');
  foreach kind in array array['view_front', 'view_three_quarter'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'partial', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public');

  v := public.flp_create_design(other, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64), 'Not yours');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, other, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'other', slug from public.flp_publish_version(other, v.design_id, 1, 'Bo', null, 'public');

  -- A hoodie in Vote that has only been in matchups, never voted for.
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2,"template":{"id":"hoodie-pullover","version":"1"}}', 'sha256:' || repeat('5', 64), 'Matchups only');
  foreach kind in array array['view_front', 'view_three_quarter', 'view_back'] loop
    insert into public.render_artifacts (design_id, version_seq, owner_id, kind, status, storage_path, sha256)
    values (v.design_id, 1, owner, kind, 'ready', 'p/' || kind, repeat('b', 64));
  end loop;
  insert into t select 'matchups', slug from public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public');
end;
$$;

select public.flp_cast_vote('eeeeeeee-7777-4777-8777-777777777772', (select value from t where name = 'listed'));
select public.flp_cast_vote('eeeeeeee-7777-4777-8777-777777777773', (select value from t where name = 'listed'));
select public.flp_cast_vote('eeeeeeee-7777-4777-8777-777777777771', (select value from t where name = 'other'));
-- Votes on designs not in Vote (as if cast before they left it) are not shown.
insert into public.publication_votes (slug, voter_id)
select value, 'eeeeeeee-7777-4777-8777-777777777772' from t where name in ('link', 'partial');
insert into public.publication_comparisons (voter_id, slug_low, slug_high, chosen_slug)
select 'eeeeeeee-7777-4777-8777-777777777772', least(a.value, b.value), greatest(a.value, b.value), a.value
from t a, t b where a.name = 'matchups' and b.name = 'other';

select set_eq(
  $$ select slug from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') $$,
  $$ select value from t where name in ('listed', 'link', 'partial', 'matchups') $$,
  'the row lists every live design of the viewer''s, listed or not, and no one else''s'
);

select results_eq(
  $$ select listed, ready, vote_count, pending_count from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'listed') $$,
  $$ values (true, true, 1, 1) $$,
  'a design in Vote says so, with its counted votes and those still held'
);

select results_eq(
  $$ select slug, vote_count, pending_count from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug in (select value from t where name in ('link', 'partial')) order by slug $$,
  $$ select value, 0, 0 from t where name in ('link', 'partial') order by value $$,
  'a design not in Vote shows no votes, even if some were cast'
);

select results_eq(
  $$ select listed, ready, vote_count, pending_count from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'matchups') $$,
  $$ values (true, true, 0, 0) $$,
  'a design with matchups and no votes is in Vote with 0 votes'
);

select set_eq(
  $$ select slug from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771', 'hoodie-pullover') $$,
  $$ select value from t where name = 'matchups' $$,
  'a template keeps only the viewer''s designs of that garment'
);

-- Its counts are the Ranking board's, whatever the template.
select results_eq(
  $$ select o.slug, o.vote_count, o.pending_count
     from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') o
     left join public.flp_board_entries(null, null) b using (slug)
     order by o.slug $$,
  $$ select o.slug, coalesce(b.vote_count, 0), coalesce(b.pending_count, 0)
     from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') o
     left join public.flp_board_entries(null, null) b using (slug)
     order by o.slug $$,
  'the counts match the board''s tally'
);

select is_empty(
  $$ select 1 from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777774') $$,
  'a viewer with no designs gets no row'
);

select results_eq(
  $$ select listed, ready from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'link') $$,
  $$ values (false, true) $$,
  'a link-only design says it is not listed'
);

select results_eq(
  $$ select listed, ready from public.flp_own_feed('eeeeeeee-7777-4777-8777-777777777771') where slug = (select value from t where name = 'partial') $$,
  $$ values (true, false) $$,
  'a design still missing a picture says it is not ready'
);

select is_empty(
  $$ select 1 from public.flp_own_feed(null) $$,
  'no viewer, no row'
);

select ok(
  not has_function_privilege('anon', 'public.flp_own_feed(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.flp_own_feed(uuid, text)', 'execute'),
  'only the server can read it'
);

select * from finish();
rollback;
