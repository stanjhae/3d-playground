import { describe, expect, test } from 'vitest'

import { GET as getOg } from '../../api/og'
import { GET as getOgPage } from '../../api/og-page'
import { handleSharePage } from './flp-api/share-page'
import { createStoredDesign, resetDesignsStore } from './designs-store'
import {
  lookCardHead,
  lookCardHtml,
  lookShareImage,
  ogDefaultRelativePath,
  ogStillRelativePath,
  shareCardHead,
  shareCardHtml,
  shareDescription,
} from './og-card'

const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAACq/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='

describe('lookCardHead', () => {
  test('escapes markup and quotes in a look title', () => {
    const head = lookCardHead({ title: `Silk & <lace> "01" it's`, author: 'Max', imageUrl: 'https://house.test/a.png', pageUrl: 'https://house.test/look/a' })
    expect(head).toContain('content="Silk &amp; &lt;lace&gt; &quot;01&quot; it&#39;s"')
    expect(head).not.toContain('<lace>')
  })
})

describe('og paths', () => {
  test('uses a house still when the look has one', () => {
    expect(ogStillRelativePath({ lookId: 'look-midnight-silk' })).toBe(
      'public/stills/look-midnight-silk.png',
    )
  })

  test('ignores a look id that cannot be a file name', () => {
    expect(ogStillRelativePath({ lookId: '../secret' })).toBeNull()
    expect(ogDefaultRelativePath()).toBe('public/og-default.png')
  })
})

describe('lookCardHtml', () => {
  test('writes a PNG card for crawlers', () => {
    const html = lookCardHtml({
      title: 'Midnight Silk & Co',
      author: 'Elise',
      imageUrl: 'https://house.test/api/og?lookId=look-midnight-silk',
      pageUrl: 'https://house.test/look/look-midnight-silk',
    })

    expect(html).toContain('Midnight Silk &amp; Co')
    expect(html).toContain('og:image:type" content="image/png"')
    expect(html).toContain('/api/og?lookId=look-midnight-silk')
  })
})

describe('og HTTP', () => {
  test('serves a PNG card', async () => {
    const response = await getOg(
      new Request('http://localhost/api/og?lookId=look-atelier-ivory'),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(80)
  })

  test('serves a look card page', async () => {
    const response = await getOgPage(
      new Request('http://localhost/api/og-page?id=look-midnight-silk'),
    )
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/html')
    expect(html).toContain('Midnight Silk Column')
    expect(html).toContain('Gown · Ink Cotton')
    expect(html).toContain('Gown by Style3D CG, CC BY 4.0')
    expect(html).toContain('image/png')
  })

  test('an empty or unknown look gets the site card with a 200, never a 500 (benchmark P2-4)', async () => {
    for (const query of ['?lookId=', '', '?lookId=nope-not-a-look']) {
      const response = await getOg(new Request(`http://localhost/api/og${query}`))

      expect(response.status, query).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('image/png')
    }
  })

  test('a look page without an id points at the site card, with what the site is', async () => {
    const html = await (await getOgPage(new Request('http://localhost/api/og-page?id='))).text()

    expect(html).toContain('og:image" content="http://localhost/og-default.png"')
    expect(html).toContain('og:image:width" content="1200"')
    expect(html).not.toContain('/api/og?lookId=')
    expect(html).toContain('Design garments in 3D and put them to the vote.')
    expect(html).not.toContain('The house is open')
  })

  test('serves a stored guest look, not only a seed', async () => {
    resetDesignsStore()
    const created = createStoredDesign({
      draft: {
        title: 'Guest Silk 01',
        author: 'Guest',
        thumbnailDataUrl: TINY_JPEG,
        overrides: [
          {
            meshName: 'body',
            color: '#f6e7d8',
            mapId: 'silk-shine',
          },
        ],
        garmentId: 'gown',
      },
    })

    const response = await getOgPage(
      new Request(`http://localhost/api/og-page?id=${created.id}`),
    )
    const html = await response.text()

    expect(html).toContain('Guest Silk 01')
    expect(html).toContain('Gown · Silk')
    expect(html).toContain(`lookId=${created.id}`)
    expect(html).toContain('og:image:type" content="image/jpeg"')
  })

  test('serves a guest still from the stored data url', async () => {
    resetDesignsStore()
    const created = createStoredDesign({
      draft: {
        title: 'Guest Silk 01',
        author: 'Guest',
        thumbnailDataUrl: TINY_JPEG,
        overrides: [
          {
            meshName: 'body',
            color: '#f6e7d8',
            mapId: 'silk-shine',
          },
        ],
        garmentId: 'gown',
      },
    })

    const response = await getOg(
      new Request(`http://localhost/api/og?lookId=${created.id}`),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/jpeg')
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(8)
  })

  test('falls back to the house card when a data url will not decode', async () => {
    resetDesignsStore()
    const created = createStoredDesign({
      draft: {
        title: 'Guest Silk 01',
        author: 'Guest',
        thumbnailDataUrl: 'data:image/jpeg;base64,!!!!',
        overrides: [
          {
            meshName: 'body',
            color: '#f6e7d8',
            mapId: 'silk-shine',
          },
        ],
        garmentId: 'gown',
      },
    })

    const page = await getOgPage(
      new Request(`http://localhost/api/og-page?id=${created.id}`),
    )
    const image = await getOg(
      new Request(`http://localhost/api/og?lookId=${created.id}`),
    )

    expect(await page.text()).toContain('og:image:type" content="image/png"')
    expect(image.status).toBe(200)
    expect(image.headers.get('Content-Type')).toBe('image/png')
  })
})

describe('lookShareImage', () => {
  test('uses the house still path as a png', () => {
    expect(
      lookShareImage({
        origin: 'https://house.test',
        lookId: 'look-midnight-silk',
        thumbnailDataUrl: '/stills/look-midnight-silk.png',
      }),
    ).toEqual({
      imageUrl: 'https://house.test/stills/look-midnight-silk.png',
      imageType: 'image/png',
    })
  })

  test('points a guest still at the image route as jpeg', () => {
    expect(
      lookShareImage({
        origin: 'https://house.test',
        lookId: 'look-guest',
        thumbnailDataUrl: TINY_JPEG,
      }),
    ).toEqual({
      imageUrl: 'https://house.test/api/og?lookId=look-guest',
      imageType: 'image/jpeg',
    })
  })
})

describe('shareCardHtml', () => {
  const shared = {
    slug: '0123456789abcdef',
    title: 'Tee "01" <script>alert(1)</script> & co',
    displayName: '<b>Ada</b> & "friends"',
    imageUrl: 'https://house.test/api/flp/public/0123456789abcdef/image',
    imageType: 'image/jpeg',
  }

  test('a published design shows its title, display name and our stable image', () => {
    const html = shareCardHtml({ origin: 'https://house.test', shared })

    expect(html).toContain('og:title" content="Tee &quot;01&quot; &lt;script&gt;alert(1)&lt;/script&gt; &amp; co"')
    expect(html).toContain(
      'og:description" content="Vote for “Tee &quot;01&quot; &lt;script&gt;alert(1)&lt;/script&gt; &amp; co” by &lt;b&gt;Ada&lt;/b&gt; &amp; &quot;friends&quot; — designed in 3D on Fashion Leader Vote."',
    )
    expect(html).toContain('og:site_name" content="Fashion Leader Vote"')
    expect(html).toContain('og:image" content="https://house.test/api/flp/public/0123456789abcdef/image"')
    expect(html).toContain('twitter:image" content="https://house.test/api/flp/public/0123456789abcdef/image"')
    expect(html).toContain('og:image:type" content="image/jpeg"')
    expect(html).toContain('og:url" content="https://house.test/s/0123456789abcdef"')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
  })

  test('without a display name it does not invent an author', () => {
    const html = shareCardHtml({ origin: 'https://house.test', shared: { ...shared, title: 'Tee', displayName: null } })

    expect(html).toContain('og:description" content="Vote for “Tee” — designed in 3D on Fashion Leader Vote."')
    expect(html).not.toContain(' by ')
  })

  test('a share page asks crawlers not to index it, published or not, and names the site once', () => {
    const published = { ...shared, title: 'Tee', displayName: null }

    for (const html of [
      shareCardHtml({ origin: 'https://house.test', shared: published }),
      shareCardHead({ origin: 'https://house.test', shared: published }),
      shareCardHtml({ origin: 'https://house.test', shared: null }),
      shareCardHead({ origin: 'https://house.test', shared: null }),
    ]) {
      expect(html).toContain('<meta name="robots" content="noindex" />')
    }

    expect(shareCardHead({ origin: 'https://house.test', shared: null })).toContain('<title>Fashion Leader Vote</title>')
    expect(shareCardHead({ origin: 'https://house.test', shared: published })).toContain('<title>Tee · Fashion Leader Vote</title>')
  })

  test('an unknown or unpublished design gets the site card only', () => {
    const html = shareCardHtml({ origin: 'https://house.test', shared: null })

    expect(html).toContain('og:title" content="Fashion Leader Vote"')
    expect(html).toContain('og:image" content="https://house.test/og-default.png"')
    expect(html).toContain('og:image:width" content="1200"')
    expect(html).toContain('og:image:height" content="630"')
    expect(html).toContain('twitter:card" content="summary_large_image"')
    expect(html).toContain('og:url" content="https://house.test/"')
    expect(html).toContain('og:description" content="Design garments in 3D and put them to the vote."')
    expect(html).not.toContain('The house is open')
    expect(html).not.toContain('/api/flp/public/')
  })

  test('the share page never reflects the requested slug when nothing is published', async () => {
    for (const loadShell of [async () => null, async () => '<!doctype html><html><head><title>x</title></head><body></body></html>']) {
      const response = await handleSharePage({
        env: null,
        loadShell,
        request: new Request('https://house.test/api/og-share?slug=%22%3E%3Cscript%3Ex%3C%2Fscript%3E'),
      })
      const html = await response.text()

      expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(html).toContain('og:title" content="Fashion Leader Vote"')
      expect(html).not.toContain('<script')
      expect(html).not.toContain('&lt;script')
    }
  })
})

describe('share card image (1200×630)', () => {
  const card = {
    slug: '0123456789abcdef',
    title: 'Hood up',
    displayName: 'Ada',
    imageUrl: 'https://house.test/s/0123456789abcdef/card.jpg?seq=2&c=0123456789abcdef',
    imageType: 'image/jpeg',
    isCard: true,
  }
  const escapedUrl = card.imageUrl.replaceAll('&', '&amp;')

  test('a design with a share card declares it as a large 1200×630 image, with alt text', () => {
    const head = shareCardHead({ origin: 'https://house.test', shared: card })

    expect(head).toContain(`og:image" content="${escapedUrl}"`)
    expect(head).toContain(`twitter:image" content="${escapedUrl}"`)
    expect(head).toContain('og:image:width" content="1200"')
    expect(head).toContain('og:image:height" content="630"')
    expect(head).toContain('twitter:card" content="summary_large_image"')
    expect(head).toContain(`og:image:alt" content="Hood up by Ada: the garment&#39;s front view, with the call to vote on Fashion Leader Vote"`)
    expect(head).toContain('twitter:image:alt" content="Hood up by Ada:')
  })

  test('a link-only design previews its portrait front view as a summary card, without claiming a size', () => {
    const head = shareCardHead({
      origin: 'https://house.test',
      shared: { ...card, imageUrl: 'https://house.test/api/flp/public/0123456789abcdef/image', isCard: false, listed: false },
    })

    expect(head).toContain('og:image" content="https://house.test/api/flp/public/0123456789abcdef/image"')
    expect(head).toContain('twitter:card" content="summary"')
    expect(head).not.toContain('og:image:width')
    expect(head).toContain('og:image:alt" content="Hood up by Ada, front view"')
  })
})

describe('shareDescription', () => {
  test('leads with the call to vote, the title and the maker, and says what the site is', () => {
    expect(shareDescription({ title: 'Hood up', displayName: 'Ada' })).toBe('Vote for “Hood up” by Ada — designed in 3D on Fashion Leader Vote.')
  })

  test('a link-only design is not asked to be voted for', () => {
    const line = shareDescription({ title: 'Hood up', displayName: 'Ada', listed: false })
    expect(line).toBe('“Hood up” by Ada, designed in 3D on Fashion Leader Vote.')
    expect(line).not.toContain('Vote for')
  })

  test('without a name the title alone, quoted', () => {
    expect(shareDescription({ title: 'Wow!', displayName: null })).toBe('Vote for “Wow!” — designed in 3D on Fashion Leader Vote.')
  })

  test('spends nothing on the licence: the credit and disclaimer are on the page itself', () => {
    const line = shareDescription({ title: 'T'.repeat(80), displayName: 'A'.repeat(40) })

    expect(line.length).toBeLessThanOrEqual(200)
    expect(line).not.toContain('CC BY')
    expect(line).not.toContain('Creator-supplied')
  })
})
