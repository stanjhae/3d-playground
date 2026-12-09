import { describe, expect, test } from 'vitest'

import { findForbiddenClaim } from './claims-patterns'
import { LICENCE_COPY, licenceWithin } from './licence-credit'
import { NO_CHOICES, reviewState, withAudience } from './publish-review'

const PUBLIC_CC = { status: 'published', licence: 'cc_by_4', allowRemix: true } as const
const allowed = (state: ReturnType<typeof reviewState>) => state.licenceOptions.filter((option) => option.allowed).map((option) => option.licence)

describe('the publish review’s choices', () => {
  test('untouched, it shows the publication as it is; a first publish starts link-only and reserved', () => {
    expect(reviewState({ choices: NO_CHOICES, publication: PUBLIC_CC, licenceCap: null })).toMatchObject({
      audience: 'public',
      licence: 'cc_by_4',
      allowRemix: true,
    })
    expect(reviewState({ choices: NO_CHOICES, publication: null, licenceCap: null })).toMatchObject({
      audience: 'link',
      licence: 'all_rights_reserved',
      allowRemix: false,
    })
  })

  test('clearing the choices (Cancel, another design) drops every pick', () => {
    const picked = { audience: 'public', licence: 'cc_by_nc_4', allowRemix: false } as const
    const before = reviewState({ choices: picked, publication: null, licenceCap: null })
    expect(before).toMatchObject({ audience: 'public', licence: 'cc_by_nc_4' })
    expect(reviewState({ choices: NO_CHOICES, publication: null, licenceCap: null })).toMatchObject({ audience: 'link', licence: 'all_rights_reserved' })
    expect(NO_CHOICES).toEqual({ audience: null, licence: null, allowRemix: null })
  })

  test('going link-only drops a CC pick, so coming back is all rights reserved', () => {
    const cc = { ...NO_CHOICES, audience: 'public', licence: 'cc_by_4' } as const
    const there = withAudience({ choices: cc, audience: 'link' })
    expect(reviewState({ choices: there, publication: null, licenceCap: null }).licence).toBe('all_rights_reserved')
    const back = withAudience({ choices: there, audience: 'public' })
    expect(reviewState({ choices: back, publication: null, licenceCap: null }).licence).toBe('all_rights_reserved')
  })

  test('a CC licence turns remixing on; all rights reserved keeps the checkbox', () => {
    const choices = { audience: 'public', licence: 'cc_by_nc_4', allowRemix: false } as const
    expect(reviewState({ choices, publication: null, licenceCap: null })).toMatchObject({ allowRemix: true, licenceIncludesRemix: true })
    expect(reviewState({ choices: { ...choices, licence: 'all_rights_reserved' }, publication: null, licenceCap: null }).allowRemix).toBe(false)
  })

  test('a first public publish leaves remixing off until the designer ticks it', () => {
    const choices = { ...NO_CHOICES, audience: 'public' } as const
    expect(reviewState({ choices, publication: null, licenceCap: null }).allowRemix).toBe(false)
    expect(reviewState({ choices: { ...choices, allowRemix: true }, publication: null, licenceCap: null }).allowRemix).toBe(true)
  })
})

describe('a remix’s licence cap', () => {
  test('follows its source: BY allows all three, BY-NC two, all rights reserved one', () => {
    const state = (cap: 'cc_by_4' | 'cc_by_nc_4' | 'all_rights_reserved') =>
      reviewState({ choices: { ...NO_CHOICES, audience: 'public' }, publication: null, licenceCap: cap })
    expect(allowed(state('cc_by_4'))).toEqual(['all_rights_reserved', 'cc_by_4', 'cc_by_nc_4'])
    expect(allowed(state('cc_by_nc_4'))).toEqual(['all_rights_reserved', 'cc_by_nc_4'])
    expect(allowed(state('all_rights_reserved'))).toEqual(['all_rights_reserved'])
    expect(state('cc_by_4').capped).toBe(false)
    expect(state('cc_by_nc_4').capped).toBe(true)
  })

  test('a design that is not a remix offers every licence and says nothing', () => {
    const state = reviewState({ choices: { ...NO_CHOICES, audience: 'public' }, publication: null, licenceCap: null })
    expect(allowed(state)).toHaveLength(3)
    expect(state.capped).toBe(false)
  })

  test('a licence above the cap (the source tightened since) shows as all rights reserved', () => {
    expect(reviewState({ choices: NO_CHOICES, publication: PUBLIC_CC, licenceCap: 'cc_by_nc_4' }).licence).toBe('all_rights_reserved')
    expect(licenceWithin({ licence: 'cc_by_nc_4', cap: 'cc_by_4' })).toBe(true)
    expect(licenceWithin({ licence: 'cc_by_4', cap: 'cc_by_nc_4' })).toBe(false)
  })

  test('the reason is plain and makes no claim', () => {
    expect(LICENCE_COPY.remixCapped).toBe('A remix can’t be shared more freely than the design it came from.')
    expect(findForbiddenClaim({ text: LICENCE_COPY.remixCapped })).toBeNull()
  })
})
