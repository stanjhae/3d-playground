import { describe, expect, test } from 'vitest'

import { PUBLICATION_LICENCES } from './flp-api/contract'
import { findForbiddenClaim } from './claims-patterns'
import { LICENCE_COPY, LICENCE_ORDER, creditLine, licenceAllowsRemix, licenceDeed, licenceLabel } from './licence-credit'

describe('licences', () => {
  test('the review offers every licence, the one that grants nothing first', () => {
    expect([...LICENCE_ORDER].sort()).toEqual([...PUBLICATION_LICENCES].sort())
    expect(LICENCE_ORDER[0]).toBe('all_rights_reserved')
  })

  test('each CC licence links to Creative Commons’ own deed; all rights reserved has none', () => {
    expect(licenceDeed({ licence: 'cc_by_4' })).toBe('https://creativecommons.org/licenses/by/4.0/')
    expect(licenceDeed({ licence: 'cc_by_nc_4' })).toBe('https://creativecommons.org/licenses/by-nc/4.0/')
    expect(licenceDeed({ licence: 'all_rights_reserved' })).toBeNull()
  })

  test('only a CC licence implies remixing, as the server says', () => {
    expect(licenceAllowsRemix({ licence: 'all_rights_reserved' })).toBe(false)
    expect(licenceAllowsRemix({ licence: 'cc_by_4' })).toBe(true)
    expect(licenceAllowsRemix({ licence: 'cc_by_nc_4' })).toBe(true)
  })

  test('the words make no claim the alpha can’t back', () => {
    const words = [
      ...Object.values(LICENCE_COPY.options).flatMap((option) => [option.label, option.hint]),
      LICENCE_COPY.legend,
      LICENCE_COPY.remixIncluded,
      LICENCE_COPY.noReuseCc,
      LICENCE_COPY.deedLink,
    ]
    expect(words.map((text) => findForbiddenClaim({ text })).filter(Boolean)).toEqual([])
  })
})

describe('the share page’s credit line', () => {
  test('names the designer and the licence', () => {
    expect(creditLine({ creator: 'Mina', licence: 'all_rights_reserved' }).text).toBe('By Mina · All rights reserved')
    expect(creditLine({ creator: 'Mina', licence: 'cc_by_4' })).toEqual({
      by: 'By Mina',
      label: 'CC BY 4.0',
      deed: 'https://creativecommons.org/licenses/by/4.0/',
      text: 'By Mina · CC BY 4.0',
    })
  })

  test('without a public name, only the licence', () => {
    expect(creditLine({ creator: null, licence: 'cc_by_nc_4' }).text).toBe('CC BY-NC 4.0')
    expect(creditLine({ creator: '  ', licence: 'cc_by_nc_4' }).by).toBeNull()
  })

  test('a payload from before licences reads as all rights reserved', () => {
    expect(creditLine({ creator: 'Mina', licence: undefined }).text).toBe('By Mina · All rights reserved')
    expect(licenceLabel({ licence: 'cc_by_nc_4' })).toBe('CC BY-NC 4.0')
  })
})
