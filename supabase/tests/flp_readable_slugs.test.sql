begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

-- The readable part ------------------------------------------------------------

select is(public.flp_slug_base('Midnight Bloom'), 'midnight-bloom', 'a title becomes lowercase words joined by hyphens');
select is(public.flp_slug_base('  Café  Crème — No. 5! '), 'cafe-creme-no-5', 'accents are dropped and punctuation separates words');
select is(public.flp_slug_base('Untitled hoodie'), 'hoodie', 'an untitled design is named after its garment');
select is(public.flp_slug_base('Untitled shirt & skirt'), 'shirt-skirt', 'a two-word garment keeps both words');
select is(public.flp_slug_base('Untitled No. 5'), 'untitled-no-5', 'a name the designer chose stays theirs');
select is(public.flp_slug_base('夜の花', 'tee-crew-short'), 'tee', 'a title with no Latin letters falls back to the template''s garment');
select is(public.flp_slug_base('!!!'), 'design', 'with nothing else to go on, the slug says design');
select is(
  public.flp_slug_base('The quick brown fox jumps over the lazy dog again'),
  'the-quick-brown-fox-jumps-over',
  'a long title is cut at a whole word, within 32 characters'
);
select is(
  public.flp_slug_base(repeat('a', 50)),
  repeat('a', 32),
  'one long word is cut at 32 characters'
);

-- New publications ---------------------------------------------------------------

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test');

create temp table t (name text primary key, id uuid);

insert into t
select 'bloom', design_id from public.flp_create_design(
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-0000-4000-8000-000000000001',
  '{"schemaVersion":2}', 'sha256:' || repeat('a', 64), 'Midnight Bloom'
);

select matches(
  (select slug from public.flp_publish_version(
    '11111111-1111-4111-8111-111111111111', (select id from t where name = 'bloom'), 1
  )),
  '^midnight-bloom-[a-z0-9]{4}$',
  'a new publication gets a readable slug with a short suffix'
);

create temp table first_slug as
select slug from public.publications where design_id = (select id from t where name = 'bloom');

update public.designs set title = 'Renamed' where id = (select id from t where name = 'bloom');

select lives_ok(
  format(
    $$ select public.flp_revoke_publication('11111111-1111-4111-8111-111111111111', %L) $$,
    (select id from t where name = 'bloom')
  ),
  'owner can unpublish'
);

select is(
  (select slug from public.flp_publish_version(
    '11111111-1111-4111-8111-111111111111', (select id from t where name = 'bloom'), 1
  )),
  (select slug from first_slug),
  'renaming and publishing again keep the same link'
);

-- Old links ----------------------------------------------------------------------

select lives_ok(
  $$ update public.publications set slug = 'a1b2c3d4e5f60718'
     where slug = (select slug from first_slug) $$,
  'an existing 16-character slug is still valid'
);

select is(
  (select slug from public.flp_publish_version(
    '11111111-1111-4111-8111-111111111111', (select id from t where name = 'bloom'), 1
  )),
  'a1b2c3d4e5f60718',
  'a design published under an old slug keeps it'
);

select throws_ok(
  $$ update public.publications set slug = 'Not A Slug' where slug = 'a1b2c3d4e5f60718' $$,
  '23514', null, 'a slug must be the old or the readable form'
);

select is(
  (select count(distinct public.flp_new_slug('Same name')) from generate_series(1, 20)),
  20::bigint,
  'the suffix makes the same title''s slugs different'
);

select * from finish();
rollback;
