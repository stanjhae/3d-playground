begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('eeeeeeee-1111-4111-8111-111111111111', 'private-link-owner@example.test');

create temp table t (name text primary key, value text);

do $$
declare
  owner uuid := 'eeeeeeee-1111-4111-8111-111111111111';
  v public.design_versions;
begin
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('1', 64), 'Secret tee');
  insert into t values ('private', v.design_id::text);
  v := public.flp_create_design(owner, gen_random_uuid(), '{"schemaVersion":2}', 'sha256:' || repeat('2', 64), 'Open tee');
  insert into t values ('open', v.design_id::text);
end;
$$;

-- First published link-only: 16 random hex characters, nothing of the title.
insert into t
select 'private-slug', slug from public.flp_publish_version(
  'eeeeeeee-1111-4111-8111-111111111111', (select value::uuid from t where name = 'private'), 1, 'Ana', null, 'link');

select matches(
  (select value from t where name = 'private-slug'), '^[a-f0-9]{16}$',
  'a design first published link-only gets a 16-hex link'
);

select doesnt_match(
  (select value from t where name = 'private-slug'), 'secret|tee',
  'its link says nothing of its title'
);

select isnt(public.flp_private_slug(), public.flp_private_slug(), 'two private slugs differ');

-- Going public later keeps that link.
select is(
  (select slug from public.flp_publish_version(
    'eeeeeeee-1111-4111-8111-111111111111', (select value::uuid from t where name = 'private'), 1, 'Ana', null, 'public')),
  (select value from t where name = 'private-slug'),
  'the link is kept when the design is later listed'
);

-- First published to everyone: the readable link, as before.
insert into t
select 'open-slug', slug from public.flp_publish_version(
  'eeeeeeee-1111-4111-8111-111111111111', (select value::uuid from t where name = 'open'), 1, 'Ana', null, 'public');

select matches(
  (select value from t where name = 'open-slug'), '^open-tee-[a-z0-9]{4}$',
  'a design first published to everyone keeps the readable link'
);

select is(
  (select slug from public.flp_publish_version(
    'eeeeeeee-1111-4111-8111-111111111111', (select value::uuid from t where name = 'open'), 1, 'Ana', null, 'link')),
  (select value from t where name = 'open-slug'),
  'and keeps it when it later goes link-only'
);

select * from finish();
rollback;
