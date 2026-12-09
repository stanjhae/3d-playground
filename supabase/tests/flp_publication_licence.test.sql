begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, email) values
  ('ffffffff-1111-4111-8111-111111111111', 'licence-owner@example.test'),
  ('ffffffff-2222-4222-8222-222222222222', 'licence-remixer@example.test');

create temp table t (name text primary key, value text);

do $$
declare
  owner uuid := 'ffffffff-1111-4111-8111-111111111111';
  v public.design_versions;
begin
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('1', 64), 'Licence tee');
  insert into t values ('design', v.design_id::text);
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('2', 64), 'Second tee');
  insert into t values ('second', v.design_id::text);
end;
$$;

-- Shape ----------------------------------------------------------------------

select has_column('public', 'publications', 'licence', 'publications record a licence');
select col_default_is('public', 'publications', 'licence', 'all_rights_reserved', 'publications grant nothing by default');
select col_not_null('public', 'publications', 'licence', 'every publication has a licence');

-- A first publish with no licence: all rights reserved, remixing as chosen.
select is(
  (select row(licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', false, 'public')),
  '(all_rights_reserved,f)',
  'a first publish with no licence sent is all rights reserved, and keeps the remix choice'
);

-- On a real row: an update that matches nothing would never meet the check.
select throws_ok(
  $$ update public.publications set licence = 'cc0'
     where design_id = (select value::uuid from t where name = 'design') $$ ,
  '23514', null,
  'only the three licences can be stored'
);

select throws_ok(
  $$ select public.flp_publish_version('ffffffff-1111-4111-8111-111111111111',
    (select value::uuid from t where name = 'design'), 1, 'Ana', null, 'public', 'cc0') $$,
  'FL422', null,
  'an unknown licence is refused'
);

-- CC implies remixing, whatever the checkbox sent.
select is(
  (select row(licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', false, 'public', 'cc_by_4')),
  '(cc_by_4,t)',
  'a CC BY publication allows remixing even with the checkbox off'
);

select is(
  (select row(licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', false, null, 'cc_by_nc_4')),
  '(cc_by_nc_4,t)',
  'a CC BY-NC publication allows remixing too (non-commercial adaptation)'
);

-- Null keeps the current licence.
select is(
  (select licence from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana')),
  'cc_by_nc_4',
  'republishing with no licence sent keeps the current one'
);

select is(
  (select allow_remix from public.publications where design_id = (select value::uuid from t where name = 'design')),
  true,
  'and keeps remixing on with it'
);

-- Back to all rights reserved: the checkbox decides again.
select is(
  (select row(licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', false, null, 'all_rights_reserved')),
  '(all_rights_reserved,f)',
  'all rights reserved takes the remix checkbox again'
);

-- Link-only always reserves all rights and allows no remix.
select is(
  (select row(status, licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', true, 'link', 'cc_by_4')),
  '(unlisted,all_rights_reserved,f)',
  'a link-only publish stores all rights reserved and no remix, whatever was sent'
);

select is(
  (select row(status, licence)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', null, null, 'cc_by_4')),
  '(unlisted,all_rights_reserved)',
  'a link-only republish with no audience sent stays link-only and reserved'
);

-- Public, then switched to link-only by the live panel (no licence sent): reset.
select is(
  (select licence from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'second'), 1, null, null, 'public', 'cc_by_4')),
  'cc_by_4',
  'a second design is published CC BY'
);

select is(
  (select row(status, licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'second'), 1, null, null, 'link')),
  '(unlisted,all_rights_reserved,f)',
  'switching it to link-only resets the licence'
);

select is(
  (select row(status, licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'second'), 1, null, null, 'public')),
  '(published,all_rights_reserved,f)',
  'and switching it back to public does not bring the CC licence back'
);

-- A remix is capped by its source's licence ----------------------------------

do $$
declare
  owner uuid := 'ffffffff-1111-4111-8111-111111111111';
  remixer uuid := 'ffffffff-2222-4222-8222-222222222222';
  v public.design_versions;
  source_slug text;
begin
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('3', 64), 'Source tee');
  insert into t values ('source', v.design_id::text);
  source_slug := (public.flp_publish_version(owner, v.design_id, 1, 'Ana', null, 'public', 'cc_by_nc_4')).slug;
  insert into t values ('source_slug', source_slug);
  v := public.flp_remix_publication(remixer, source_slug, 1, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('4', 64));
  insert into t values ('remix', v.design_id::text);
end;
$$;

select is(public.flp_remix_licence_cap((select value::uuid from t where name = 'design')), null, 'a design that is not a remix has no cap');
select is(public.flp_remix_licence_cap((select value::uuid from t where name = 'remix')), 'cc_by_nc_4', 'a remix is capped at its source''s licence');

select throws_ok(
  $$ select public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1, null, null, 'public', 'cc_by_4') $$,
  'FL422', 'A remix can’t be shared more freely than the design it came from.',
  'a remix of a CC BY-NC design cannot be CC BY'
);

select is(
  (select licence from public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1, null, null, 'public', 'cc_by_nc_4')),
  'cc_by_nc_4',
  'it can be CC BY-NC, like its source'
);

-- The source tightens to all rights reserved: keeping CC BY-NC is now refused.
select lives_ok(
  $$ select public.flp_publish_version('ffffffff-1111-4111-8111-111111111111',
    (select value::uuid from t where name = 'source'), 1, 'Ana', true, 'public', 'all_rights_reserved') $$,
  'the source moves to all rights reserved'
);

select throws_ok(
  $$ select public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1) $$,
  'FL422', 'A remix can’t be shared more freely than the design it came from.',
  'a republish that keeps a licence the source no longer allows is refused, not lowered'
);

select is(
  (select licence from public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1, null, null, 'public', 'all_rights_reserved')),
  'all_rights_reserved',
  'all rights reserved is always allowed'
);

select lives_ok(
  $$ select public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1, null, null, 'link') $$,
  'link-only is always allowed'
);

-- The source opens up to CC BY: every licence is allowed.
select lives_ok(
  $$ select public.flp_publish_version('ffffffff-1111-4111-8111-111111111111',
    (select value::uuid from t where name = 'source'), 1, 'Ana', null, 'public', 'cc_by_4') $$,
  'the source moves to CC BY'
);

select is(
  (select licence from public.flp_publish_version('ffffffff-2222-4222-8222-222222222222',
    (select value::uuid from t where name = 'remix'), 1, null, null, 'public', 'cc_by_4')),
  'cc_by_4',
  'a remix of a CC BY design can be CC BY'
);

-- The source is unpublished: the conservative cap.
select lives_ok(
  $$ select public.flp_revoke_publication('ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'source')) $$,
  'the source is unpublished'
);

select is(public.flp_remix_licence_cap((select value::uuid from t where name = 'remix')), 'all_rights_reserved',
  'a remix of an unpublished design is capped at all rights reserved');

-- The source's account is deleted (the slug is cleared): still capped.
update public.designs set remixed_from_slug = null where id = (select value::uuid from t where name = 'remix');

select is(public.flp_remix_licence_cap((select value::uuid from t where name = 'remix')), 'all_rights_reserved',
  'a remix whose source is gone stays capped at all rights reserved');

-- Only the service role may call it, as before.
select ok(
  not has_function_privilege('authenticated', 'public.flp_publish_version(uuid, uuid, integer, text, boolean, text, text)', 'execute'),
  'signed-in users cannot call the publish function directly'
);

select ok(
  not has_function_privilege('authenticated', 'public.flp_remix_licence_cap(uuid)', 'execute'),
  'signed-in users cannot read caps directly'
);

select * from finish();
rollback;
