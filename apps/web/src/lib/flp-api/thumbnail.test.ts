import { describe, expect, test } from 'vitest'

import { rgbaPng } from '../image-fixtures'
import { DRAFT_THUMBNAIL, checkDraftThumbnail, draftThumbnailPath, webpSize } from './thumbnail'
import { toBase64, webpFixture } from './thumbnail-fixtures'

const { width, height } = DRAFT_THUMBNAIL

describe('a stored card still (collaborator point 13)', () => {
  test.each(['VP8 ', 'VP8L', 'VP8X'] as const)('a %s WebP’s size is read from its header', (chunk) => {
    expect(webpSize({ bytes: webpFixture({ width, height, chunk }) })).toMatchObject({ width, height })
  })

  test('an animated WebP, or bytes that are not a WebP, have no size', () => {
    expect(webpSize({ bytes: webpFixture({ width, height, chunk: 'VP8X', animated: true }) })).toBeNull()
    expect(webpSize({ bytes: new Uint8Array(64) })).toBeNull()
    // A header whose RIFF length runs past the bytes is a cut-off file.
    expect(webpSize({ bytes: webpFixture({ width, height }).slice(0, 40) })).toBeNull()
  })

  test('only a 240×260 WebP or PNG is stored', async () => {
    const webp = await checkDraftThumbnail({ data: toBase64(webpFixture({ width, height })) })
    const png = await checkDraftThumbnail({ data: toBase64(await rgbaPng({ width, height })) })
    expect(webp).toMatchObject({ ok: true, mimeType: 'image/webp' })
    expect(png).toMatchObject({ ok: true, mimeType: 'image/png' })

    for (const refused of [
      toBase64(webpFixture({ width: 480, height: 600 })),
      toBase64(await rgbaPng({ width: 4, height: 4 })),
      toBase64(new Uint8Array([1, 2, 3, 4])),
      'not base64!',
      toBase64(webpFixture({ width, height, filler: DRAFT_THUMBNAIL.maxBytes })),
    ]) {
      expect((await checkDraftThumbnail({ data: refused })).ok).toBe(false)
    }
  })

  test('a still lives under the design’s own folder, one file per version', () => {
    expect(draftThumbnailPath({ ownerId: 'o', designId: 'd', seq: 7, mimeType: 'image/webp' })).toBe('o/d/thumbs/v7.webp')
    expect(draftThumbnailPath({ ownerId: 'o', designId: 'd', seq: 7, mimeType: 'image/png' })).toBe('o/d/thumbs/v7.png')
  })
})
