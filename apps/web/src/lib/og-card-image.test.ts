import jpeg from 'jpeg-js'
import { describe, expect, test } from 'vitest'

import { handleShareCardImage, loadCardAssets } from './flp-api/share-card-image'
import { cardLayout, measureText, renderCardJpeg, shareCardSvg } from './og-card-image'
import { SERVER_CARD_FRAME, SHARE_CARD, shareCardImagePath } from './share-card'

/** A 2×2 JPEG stands in for the published front view. */
const FRONT = new Uint8Array(jpeg.encode({ data: new Uint8Array(2 * 2 * 4).fill(200), width: 2, height: 2 }, 90).data)

const CREDIT = 'T-shirt by ajith98adithya (modified) · CC BY 4.0'

describe('server-drawn share card (beta audit, 10 Dec)', () => {
  test('measures with the real fonts: the title face is wider than the body face, and characters no font has are left out', async () => {
    const { fonts } = await loadCardAssets()
    const display = measureText({ fonts, text: 'Midnight Bold', css: '800 64px "Inter Tight"' })
    const body = measureText({ fonts, text: 'Midnight Bold', css: '400 64px Outfit' })

    expect(display).toBeGreaterThan(300)
    expect(display).toBeGreaterThan(body)
    // Latin-ext is covered; a CJK character is skipped rather than drawn as a box.
    expect(measureText({ fonts, text: 'Łódź', css: '400 30px Outfit' })).toBeGreaterThan(30)
    expect(measureText({ fonts, text: 'A漢', css: '400 30px Outfit' })).toBe(measureText({ fonts, text: 'A', css: '400 30px Outfit' }))
  })

  test('the front view fills the larger frame, the title wraps beside it, and there are no colourway dots', async () => {
    const { fonts } = await loadCardAssets()
    const layout = cardLayout({ fonts, title: 'A considerably longer title for a summer gown that wraps', displayName: 'Ada', credit: CREDIT })

    expect(layout.frame).toMatchObject({ width: SERVER_CARD_FRAME.width, height: SERVER_CARD_FRAME.height, y: SERVER_CARD_FRAME.top })
    expect(layout.frame.x + layout.frame.width).toBeLessThanOrEqual(SHARE_CARD.width)
    expect(layout.swatches).toBeNull()
    expect(layout.title.length).toBeGreaterThan(1)
    expect(layout.title.length).toBeLessThanOrEqual(3)
    // The credit stays on the card (a licence term): under the call to vote, beside the frame, not off its foot.
    expect(layout.credit!.y).toBeGreaterThan(layout.call.box.y + layout.call.box.height)
    expect(layout.credit!.x).toBe(layout.call.box.x)
    expect(layout.credit!.y + 13).toBeLessThanOrEqual(SHARE_CARD.height)
  })

  test('words are outlines, so the card needs no system fonts, and markup in a title stays text', async () => {
    const { fonts } = await loadCardAssets()
    const svg = shareCardSvg({ fonts, title: '</svg><script>x</script>', displayName: '<b>Ada</b>', credit: CREDIT, picture: { bytes: FRONT, type: 'image/jpeg' } })

    expect(svg).not.toContain('<text')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('<b>')
    expect(svg).toContain('href="data:image/jpeg;base64,')
  })

  test('draws a 1200×630 JPEG small enough for WhatsApp', async () => {
    const { fonts, wasm } = await loadCardAssets()
    const svg = shareCardSvg({ fonts, title: 'Midnight Bold', displayName: 'FLV Tester', credit: CREDIT, picture: { bytes: FRONT, type: 'image/jpeg' } })
    const bytes = await renderCardJpeg({ svg, wasm })
    const decoded = jpeg.decode(bytes)

    expect([decoded.width, decoded.height]).toEqual([SHARE_CARD.width, SHARE_CARD.height])
    expect(bytes.byteLength).toBeLessThan(300_000)
    // The call to vote's pill is drawn in the brand red, bottom left.
    const at = (x: number, y: number) => [...decoded.data.subarray((y * decoded.width + x) * 4, (y * decoded.width + x) * 4 + 3)]
    const [red, green] = at(90, 535)
    expect(red).toBeGreaterThan(180)
    expect(green).toBeLessThan(90)
  }, 30_000)

  test('its URL is pinned to the live version and words, under /s/ where crawlers may fetch it', async () => {
    const path = await shareCardImagePath({ published: { slug: 'midnight-bold-e0jx', seq: 6, title: 'Midnight Bold', displayName: 'FLV Tester' } })

    expect(path).toMatch(/^\/s\/midnight-bold-e0jx\/card\.jpg\?seq=6&c=[0-9a-f]{16}$/)
    expect(await shareCardImagePath({ published: { slug: 'midnight-bold-e0jx', seq: 6, title: 'Midnight Bold', displayName: null } })).not.toBe(path)
  })
})

describe('share card route', () => {
  const allow = async () => ({ allowed: true as const })

  test('without a database it is a 404 that nothing may keep', async () => {
    const response = await handleShareCardImage({ request: new Request('https://house.test/s/abc/card.jpg'), env: null, limiter: allow })

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  test('over the limit is a 429 with a retry time', async () => {
    const response = await handleShareCardImage({
      request: new Request('https://house.test/api/og-card?slug=abc'),
      env: null,
      limiter: async () => ({ allowed: false, reason: 'limited', retryAfter: 12 }),
    })

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('12')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })
})
