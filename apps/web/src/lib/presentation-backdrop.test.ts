import { describe, expect, it } from 'vitest'

import { SHARE_STAGE_CLASS as APP_STAGE_CLASS } from '../components/share/ShareStage'
import { SHARE_STAGE_CLASS } from './flp-api/share-page'
import { studioStageBackdrop } from './landing-demo'
import { STUDIO_BACKDROP_CLASS } from './presentation-backdrop'

describe('the backdrop behind a still', () => {
  it('is the studio’s own sweep', () => {
    const css = STUDIO_BACKDROP_CLASS.slice('bg-['.length, -1).replaceAll(',', ', ')
    expect(css).toBe(studioStageBackdrop())
  })

  it('is behind the share stage’s poster, as the page loads and once it has', () => {
    expect(APP_STAGE_CLASS).toContain(STUDIO_BACKDROP_CLASS)
    expect(SHARE_STAGE_CLASS).toBe(APP_STAGE_CLASS)
  })
})
