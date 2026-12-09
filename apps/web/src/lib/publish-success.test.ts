import { describe, expect, test } from 'vitest'

import { livePreviewSrc } from './publish-success'

describe('livePreviewSrc', () => {
  test('a design in Vote shows its share card, of the published version', () => {
    expect(livePreviewSrc({ slug: 'queen-tee-x4t8', seq: 3, audience: 'public' })).toBe('/api/flp/public/queen-tee-x4t8/card?seq=3')
  })

  test('a link-only design shows its front view: its link preview has no card', () => {
    expect(livePreviewSrc({ slug: 'queen-tee-x4t8', seq: 3, audience: 'link' })).toBe('/api/flp/public/queen-tee-x4t8/image?seq=3')
    expect(livePreviewSrc({ slug: 'queen-tee-x4t8', seq: null, audience: 'link' })).toBe('/api/flp/public/queen-tee-x4t8/image')
  })
})
