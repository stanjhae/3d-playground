-- The coat is shown as the "Zip jacket" now (its id stays `coat`), so a new
-- one starts as "Untitled zip jacket". The readable part of a slug names
-- that garment too; "untitled coat" stays on the list for designs that
-- started under the old name. Otherwise the same as
-- 20261202120000_flp_readable_slugs.sql. Must list the same garments as
-- `GARMENTS` in garments.ts (publication-slug.test.ts checks).
create or replace function public.flp_slug_base(p_title text, p_template_id text default null)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text := lower(btrim(coalesce(p_title, '')));
  v_base text;
  v_cut text;
begin
  if v_title in (
    'untitled gown', 'untitled tee', 'untitled slip', 'untitled shirt & skirt',
    'untitled zip jacket', 'untitled coat', 'untitled shorts suit', 'untitled hoodie',
    'untitled overall dress', 'untitled trouser suit', 'untitled vest',
    'untitled crop top', 'untitled dress', 'untitled trousers', 'untitled jacket'
  ) then
    v_title := substr(v_title, char_length('untitled ') + 1);
  end if;

  -- Common accented Latin letters to their plain ones; anything else that
  -- isn't a-z or 0-9 separates words.
  v_base := replace(replace(replace(replace(v_title, 'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'ø', 'o');
  v_base := translate(
    v_base,
    'àáâãäåāăąçćčďèéêëēĕėęěğìíîïīĭįıłñńňòóôõöōŏőřśşšţťùúûüūŭůűųýÿźżž',
    'aaaaaaaaacccdeeeeeeeeegiiiiiiiilnnnooooooooorsssttuuuuuuuuuyyzzz'
  );
  v_base := btrim(regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'), '-');

  if char_length(v_base) > 32 then
    v_cut := left(v_base, 33);
    -- Cut at the last whole word when that keeps at least half the length.
    if position('-' in reverse(v_cut)) > 0
      and char_length(v_cut) - position('-' in reverse(v_cut)) >= 16 then
      v_base := left(v_cut, char_length(v_cut) - position('-' in reverse(v_cut)));
    else
      v_base := left(v_base, 32);
    end if;
    v_base := btrim(v_base, '-');
  end if;

  if v_base = '' then
    v_base := coalesce(
      nullif(regexp_replace(lower(split_part(coalesce(p_template_id, ''), '-', 1)), '[^a-z0-9]', '', 'g'), ''),
      'design'
    );
  end if;

  return v_base;
end;
$$;

revoke all on function public.flp_slug_base(text, text) from public, anon, authenticated;
grant execute on function public.flp_slug_base(text, text) to service_role;
