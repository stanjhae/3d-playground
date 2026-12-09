begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('ffffffff-1111-4111-8111-111111111111', 'licence-owner@example.test');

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

select throws_ok(
  $$ update public.publications set licence = 'cc0' $$ ,
  '23514', null,
  'only the three licences can be stored'
);

-- A first publish with no licence: all rights reserved, remixing as chosen.
select is(
  (select row(licence, allow_remix)::text from public.flp_publish_version(
    'ffffffff-1111-4111-8111-111111111111', (select value::uuid from t where name = 'design'), 1, 'Ana', false, 'public')),
  '(all_rights_reserved,f)',
  'a first publish with no licence sent is all rights reserved, and keeps the remix choice'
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

-- Only the service role may call it, as before.
select ok(
  not has_function_privilege('authenticated', 'public.flp_publish_version(uuid, uuid, integer, text, boolean, text, text)', 'execute'),
  'signed-in users cannot call the publish function directly'
);

select * from finish();
rollback;
