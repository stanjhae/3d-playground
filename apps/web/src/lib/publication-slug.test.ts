import { describe, expect, test } from 'vitest'

import MIGRATION from '../../../../supabase/migrations/20261202120000_flp_readable_slugs.sql?raw'
// The latest flp_slug_base, with the untitled names of every garment.
import SLUG_BASE from '../../../../supabase/migrations/20261210190000_flp_slug_base_zip_jacket.sql?raw'

import { GARMENTS } from './garments'
import { untitledTitle } from './my-studio-list'
import { isPublicationSlug, slugFromSharePath } from './publication-slug'

describe('publication slugs', () => {
  test.each(['3f9a1c22b7e04d11', 'midnight-bloom-k3f9', 'tee-0a1b', 'cafe-creme-no-5-zz99', `${'a'.repeat(32)}-k3f9`])(
    '%s is a slug',
    (slug) => {
      expect(isPublicationSlug(slug)).toBe(true)
    },
  )

  test.each([
    '',
    '3F9A1C22B7E04D11',
    '3f9a1c22b7e04d1',
    'midnight-bloom',
    'midnight-bloom-k3f',
    'Midnight-Bloom-k3f9',
    '-bloom-k3f9',
    'midnight--bloom-k3f9',
    'midnight bloom-k3f9',
    'café-k3f9',
    `${'a'.repeat(44)}-k3f9`,
    '../etc-k3f9',
  ])('%j is not a slug', (value) => {
    expect(isPublicationSlug(value)).toBe(false)
  })

  test('reads the slug from a share path, old and readable alike', () => {
    expect(slugFromSharePath('/s/3f9a1c22b7e04d11')).toBe('3f9a1c22b7e04d11')
    expect(slugFromSharePath('/s/midnight-bloom-k3f9/')).toBe('midnight-bloom-k3f9')
    expect(slugFromSharePath('/look/midnight-bloom-k3f9')).toBeNull()
    expect(slugFromSharePath('/s/midnight-bloom')).toBeNull()
  })

  test('the database names every untitled garment after the garment', () => {
    for (const garment of GARMENTS) {
      expect(SLUG_BASE).toContain(`'${untitledTitle({ garmentId: garment.id }).toLowerCase()}'`)
    }
    // Designs that started before the coat was renamed keep their old title.
    expect(SLUG_BASE).toContain(`'untitled coat'`)
  })

  test('the database checks the same two shapes', () => {
    expect(MIGRATION).toContain(`slug ~ '^[a-f0-9]{16}$'`)
    expect(MIGRATION).toContain(`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]{4}$'`)
    expect(MIGRATION).toContain('char_length(slug) <= 48')
  })
})
