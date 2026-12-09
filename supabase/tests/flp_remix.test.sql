begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

insert into auth.users (id, email) values
  ('eeeeeeee-1111-4111-8111-111111111111', 'remix-owner@example.test'),
  ('eeeeeeee-2222-4222-8222-222222222222', 'remixer@example.test'),
  ('eeeeeeee-3333-4333-8333-333333333333', 'remix-stranger@example.test');

create temp table t (name text primary key, value text);
grant select on t to authenticated;

-- The original: v1 published with an uploaded image, v2 a private draft.
-- A second design is published with remixes off.
do $$
declare
  owner uuid := 'eeeeeeee-1111-4111-8111-111111111111';
  v public.design_versions;
begin
  insert into public.assets (id, owner_id, status) values ('asset_remixsource01', owner, 'staged');
  update public.assets
  set status = 'ready', mime_type = 'image/png', byte_size = 1000, width = 10, height = 10,
    sha256 = repeat('a', 64), storage_path = owner::text || '/asset_remixsource01/normalized'
  where id = 'asset_remixsource01';

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2,"v":1}', 'sha256:' || repeat('1', 64), 'Sunset tee');
  insert into t values ('design', v.design_id::text);
  insert into t values ('slug', (public.flp_publish_version(owner, v.design_id, 1, 'Ana', true)).slug);
  perform public.flp_save_version(owner, v.design_id, 1, gen_random_uuid(), '{"schemaVersion":2,"v":2}', 'sha256:' || repeat('2', 64), 'autosave');

  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('3', 64), 'Closed tee');
  insert into t values ('closed', (public.flp_publish_version(owner, v.design_id, 1)).slug);
end;
$$;

-- Shape ----------------------------------------------------------------------

select has_column('public', 'publications', 'allow_remix', 'publications record whether remixes are allowed');
select col_default_is('public', 'publications', 'allow_remix', 'false', 'publications from before remixing stay off');
select has_column('public', 'designs', 'remixed_from_slug', 'designs record what they were remixed from');
select has_column('public', 'designs', 'remixed_from_seq', 'designs record which published version they copied');

-- Publishing -----------------------------------------------------------------

select is(
  (select allow_remix from public.publications where slug = (select value from t where name = 'slug')),
  true,
  'a publication can allow remixes'
);

select is(
  (select allow_remix from public.publications where slug = (select value from t where name = 'closed')),
  false,
  'a first publication with no choice sent allows no remixes (owner, 9 Dec)'
);

select is(
  (select allow_remix from public.flp_publish_version(
    'eeeeeeee-1111-4111-8111-111111111111',
    (select design_id from public.publications where slug = (select value from t where name = 'closed')), 1)),
  false,
  'republishing without a choice keeps the current one'
);

-- Remixing -------------------------------------------------------------------

select throws_ok(
  format($$ select public.flp_remix_publication(null, %L, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64)) $$,
    (select value from t where name = 'slug')),
  'FL401', null,
  'remixing needs an account'
);

select throws_ok(
  format($$ select public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', %L, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64)) $$,
    (select value from t where name = 'closed')),
  'FL403', null,
  'a design with remixes off is refused'
);

select throws_ok(
  format($$ select public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', %L, 2, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64)) $$,
    (select value from t where name = 'slug')),
  'FL404', null,
  'only the published version can be copied, never a later draft'
);

select throws_ok(
  $$ select public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', '0000000000000000', 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64)) $$,
  'FL404', null,
  'an unknown link is not found'
);

select throws_ok(
  format($$ select public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', %L, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64),
    '[{"from":"asset_notthedesigners","to":"asset_remixcopy0001"}]') $$,
    (select value from t where name = 'slug')),
  'FL404', null,
  'an image that is not the designer''s own ready upload is refused'
);

select lives_ok(
  format($$ insert into t select 'remix', (public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', %L, 1,
    'eeeeeeee-0000-4000-8000-000000000001', '{"schemaVersion":2,"remix":true}', 'sha256:' || repeat('5', 64),
    '[{"from":"asset_remixsource01","to":"asset_remixcopy0001"}]')).design_id::text $$,
    (select value from t where name = 'slug')),
  'a signed-in visitor remixes a published design'
);

select results_eq(
  format($$ select owner_id, title, visibility, remixed_from_slug, remixed_from_seq, head_seq from public.designs where id = %L $$,
    (select value from t where name = 'remix')),
  format($$ values ('eeeeeeee-2222-4222-8222-222222222222'::uuid, 'Remix of Sunset tee'::text, 'private'::text, %L::text, 1, 1) $$,
    (select value from t where name = 'slug')),
  'the remix is a private design of the caller''s, crediting the publication'
);

select results_eq(
  format($$ select content from public.design_versions where design_id = %L $$, (select value from t where name = 'remix')),
  $$ values ('{"schemaVersion":2,"remix":true}'::jsonb) $$,
  'the remix starts with the copied document as its only version'
);

select results_eq(
  $$ select owner_id, status, sha256, storage_path from public.assets where id = 'asset_remixcopy0001' $$,
  $$ values ('eeeeeeee-2222-4222-8222-222222222222'::uuid, 'ready'::text, repeat('a', 64), 'eeeeeeee-2222-4222-8222-222222222222/asset_remixcopy0001/normalized'::text) $$,
  'the image is copied as the remixer''s own ready upload'
);

select is(
  (public.flp_remix_publication('eeeeeeee-2222-4222-8222-222222222222', (select value from t where name = 'slug'), 1,
    'eeeeeeee-0000-4000-8000-000000000001', '{"schemaVersion":2,"remix":true}', 'sha256:' || repeat('5', 64),
    '[{"from":"asset_remixsource01","to":"asset_remixcopy0001"}]')).design_id::text,
  (select value from t where name = 'remix'),
  'retrying with the same key returns the same remix'
);

select is(
  (select count(*)::integer from public.designs where owner_id = 'eeeeeeee-2222-4222-8222-222222222222'),
  1,
  'a retry makes no second design'
);

select throws_ok(
  format($$ select public.flp_remix_publication('eeeeeeee-3333-4333-8333-333333333333', %L, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('6', 64),
    '[{"from":"asset_remixsource01","to":"asset_remixcopy0001"}]') $$,
    (select value from t where name = 'slug')),
  'FL409', null,
  'an image id already taken by someone else is refused'
);

-- Credit and the original's page ---------------------------------------------

select is(
  (public.flp_publication_remixes((select value from t where name = 'slug')) ->> 'count')::integer,
  0,
  'a private remix is not counted on the original''s page'
);

select is(
  (public.flp_publication_remixes((select value from t where name = 'slug')) ->> 'allowRemix')::boolean,
  true,
  'the original''s page says remixes are allowed'
);

do $$
begin
  insert into t values ('remix_slug', (public.flp_publish_version(
    'eeeeeeee-2222-4222-8222-222222222222', (select value from t where name = 'remix')::uuid, 1, 'Ben')).slug);
end;
$$;

select is(
  public.flp_publication_remixes((select value from t where name = 'slug')) -> 'remixes',
  jsonb_build_array(jsonb_build_object('slug', (select value from t where name = 'remix_slug'), 'title', 'Remix of Sunset tee', 'displayName', 'Ben')),
  'a published remix is listed on the original''s page'
);

select is(
  public.flp_publication_remixes((select value from t where name = 'remix_slug')) -> 'remixOf',
  jsonb_build_object('slug', (select value from t where name = 'slug'), 'title', 'Sunset tee', 'displayName', 'Ana'),
  'a published remix credits the original'
);

select results_eq(
  format($$ select title, display_name from public.flp_remix_credit(%L) $$, (select value from t where name = 'slug')),
  $$ values ('Sunset tee'::text, 'Ana'::text) $$,
  'the studio credit reads the original while it is public'
);

-- Row-level security ---------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-2222-4222-8222-222222222222","role":"authenticated"}', true);

select is(
  (select count(*)::integer from public.designs where id = (select value from t where name = 'design')::uuid),
  0,
  'the remixer cannot read the original design'
);

select is(
  (select count(*)::integer from public.design_versions where design_id = (select value from t where name = 'design')::uuid),
  0,
  'the remixer cannot read the original''s versions or drafts'
);

select is(
  (select count(*)::integer from public.assets where id = 'asset_remixsource01'),
  0,
  'the remixer cannot read the original''s upload row'
);

select set_config('request.jwt.claims', '{"sub":"eeeeeeee-3333-4333-8333-333333333333","role":"authenticated"}', true);

select is(
  (select count(*)::integer from public.designs where id = (select value from t where name = 'remix')::uuid),
  0,
  'a stranger cannot read someone''s remix'
);

select throws_ok(
  format($$ select public.flp_remix_publication('eeeeeeee-3333-4333-8333-333333333333', %L, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('7', 64)) $$,
    (select value from t where name = 'slug')),
  '42501', null,
  'a signed-in client cannot call the remix function directly'
);

reset role;

-- Unpublishing the original ------------------------------------------------

do $$
begin
  perform public.flp_revoke_publication('eeeeeeee-1111-4111-8111-111111111111', (select value from t where name = 'design')::uuid);
end;
$$;

select is(
  public.flp_publication_remixes((select value from t where name = 'remix_slug')) -> 'remixOf',
  'null'::jsonb,
  'an unpublished original is no longer credited by name or link'
);

select * from finish();
rollback;
