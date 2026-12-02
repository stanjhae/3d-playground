import { describe, expect, test } from 'vitest'

import { listRailGarments } from './garments'
import { feedGarments, orderGarments } from './vote-feed-garments'

const [first, second] = listRailGarments().map((garment) => garment.id)

describe('vote feed garment chips', () => {
  test('come from the designs listed, once each, in rail order', () => {
    expect(
      feedGarments({ known: [], designs: [{ garmentId: second! }, { garmentId: first! }, { garmentId: second! }], fresh: true }),
    ).toEqual([first, second])
  })

  test('a garment with no design listed gets no chip (audit: only the viewer’s own gown)', () => {
    // The viewer's gown is left out of the feed, so nothing names a gown.
    expect(feedGarments({ known: ['gown'], designs: [{ garmentId: first! }], fresh: true })).toEqual([first])
  })

  test('a filtered read or a further page keeps the other chips', () => {
    expect(feedGarments({ known: [first!, second!], designs: [{ garmentId: second! }], fresh: false })).toEqual([
      first,
      second,
    ])
  })

  test('a garment off the rail goes last', () => {
    expect(orderGarments({ ids: ['not-on-rail', first!] })).toEqual([first, 'not-on-rail'])
  })
})
