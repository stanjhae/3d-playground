import { afterEach, describe, expect, test, vi } from 'vitest'

import { shareCardHead } from '../og-card'
import { injectBeforeRoot, replaceSiteHead } from '../html-shell'
import { takeEmbeddedPublicDesign } from '../public-embed'
import { SHARE_STAGE_CLASS as APP_STAGE_CLASS } from '../../components/share/ShareStage'
import {
  PUBLIC_PAYLOAD_ELEMENT_ID,
  SHARE_STAGE_CLASS,
  SLEEVE_DETAIL_GRID_CLASS,
  SLEEVE_GRID_CLASS,
  clearShellCache,
  fetchShell,
  injectShareHead,
  shareStatus,
} from './share-page'
import type { PublicDesign } from './publication'

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Fashion Leader Vote</title>
    <meta
      name="description"
      content="Design a look."
    />
    <meta property="og:title" content="Fashion Leader Vote" />
    <meta name="twitter:image" content="/og-default.png" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`

const PAYLOAD: PublicDesign = {
  slug: '3f9a1c22b7e04d11',
  title: '</script><script>alert(1)</script>',
  displayName: 'Ada & co',
  seq: 4,
  publishedAt: '2026-10-31T10:00:00.000Z',
  garmentId: 'hoodie',
  licence: 'all_rights_reserved',
  renders: {
    view_front: '/api/flp/public/3f9a1c22b7e04d11/image?seq=4',
    view_three_quarter: '/api/flp/public/3f9a1c22b7e04d11/image?view=view_three_quarter&seq=4',
    view_back: '/api/flp/public/3f9a1c22b7e04d11/image?view=view_back&seq=4',
  },
}

const WITH_SLEEVES: PublicDesign = {
  ...PAYLOAD,
  renders: {
    ...PAYLOAD.renders,
    view_left: '/api/flp/public/3f9a1c22b7e04d11/image?view=view_left&seq=4',
    view_right: '/api/flp/public/3f9a1c22b7e04d11/image?view=view_right&seq=4',
  },
}

const WITH_LOOKS: PublicDesign = {
  ...WITH_SLEEVES,
  renders: {
    ...WITH_SLEEVES.renders,
    look_front: '/api/flp/public/3f9a1c22b7e04d11/image?view=look_front&seq=4',
    look_back: '/api/flp/public/3f9a1c22b7e04d11/image?view=look_back&seq=4',
    colourway_2: '/api/flp/public/3f9a1c22b7e04d11/image?view=colourway_2&seq=4',
  },
}

function headFor(payload: PublicDesign | null) {
  return shareCardHead({
    origin: 'https://house.test',
    shared: payload
      ? { slug: payload.slug, title: payload.title, displayName: payload.displayName, imageUrl: 'https://house.test/x', imageType: 'image/jpeg' }
      : null,
  })
}

describe('share page head (#182, #184)', () => {
  test('replaces the site tags, preloads the front view and embeds only public fields', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(PAYLOAD), payload: PAYLOAD })

    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html).not.toContain('content="Design a look."')
    expect(html).not.toContain('property="og:title" content="Fashion Leader Vote"')
    expect(html).toContain('<link rel="preload" as="image" href="/api/flp/public/3f9a1c22b7e04d11/image?seq=4"')
    expect(html).toContain('src="/assets/index-abc.js"')
    expect(html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}"`)).toBeLessThan(html.indexOf('</head>'))
  })

  test('a title cannot close the data block or inject markup', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(PAYLOAD), payload: PAYLOAD })
    const block = html.slice(html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}">`))

    expect(block.slice(0, block.indexOf('</script>'))).not.toMatch(/<\/?script/i)
    expect(html).not.toContain('<script>alert(1)</script>')
  })

  test('`$` patterns in a title or public name stay as typed (tech pass, Dec 2026)', () => {
    const words = "a $` $' $& $$ b"
    const payload: PublicDesign = { ...PAYLOAD, title: words, displayName: words }
    const html = injectShareHead({ shell: SHELL, head: headFor(payload), payload })

    // Read as replacement patterns, these copied the shell's head and body into the page.
    expect(html.match(/<html\b/g)).toHaveLength(1)
    expect(html.match(/<\/head>/g)).toHaveLength(1)
    expect(html.match(/<div id="root">/g)).toHaveLength(1)
    expect(html).toContain('<h1 class="font-display text-4xl leading-tight [overflow-wrap:anywhere]">a $` $&#39; $&amp; $$ b</h1>')

    const json = html.slice(html.indexOf('>', html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}"`)) + 1, html.indexOf('</script>', html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}"`)))
    expect((JSON.parse(json) as PublicDesign).title).toBe(words)

    expect(replaceSiteHead({ shell: SHELL, head: `<title>${words}</title>` })).toContain(`<title>${words}</title>\n  </head>`)
    expect(injectBeforeRoot({ shell: SHELL, html: `<p>${words}</p>` })).toContain(`<p>${words}</p><div id="root"></div>`)
  })

  test('the embedded payload round-trips for its own slug only', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(PAYLOAD), payload: PAYLOAD })
    const json = html.slice(html.indexOf('>', html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}"`)) + 1, html.indexOf('</script>', html.indexOf(`id="${PUBLIC_PAYLOAD_ELEMENT_ID}"`)))
    const doc = { getElementById: () => ({ textContent: json, remove() {} }) as unknown as HTMLElement }

    expect(takeEmbeddedPublicDesign({ slug: PAYLOAD.slug, doc })).toEqual(PAYLOAD)
    expect(takeEmbeddedPublicDesign({ slug: 'ffffffffffffffff', doc })).toBeNull()
  })

  test('an unknown design gets the site card and no payload', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(null), payload: null })

    expect(html).not.toContain(PUBLIC_PAYLOAD_ELEMENT_ID)
    expect(html).not.toContain('rel="preload"')
    expect(html).toContain('og:image" content="https://house.test/og-default.png"')
  })

  test('a published design drops the JS preloads so the first image is not queued behind them', () => {
    const shell = SHELL.replace(
      '</head>',
      '<link rel="modulepreload" crossorigin href="/assets/a.js">\n    <link rel="modulepreload" crossorigin href="/assets/b.js">\n  </head>',
    )

    const html = injectShareHead({ shell, head: headFor(PAYLOAD), payload: PAYLOAD })

    expect(html).not.toContain('modulepreload')
    expect(html).toContain('src="/assets/index-abc.js"')
    expect(html).toContain('rel="preload" as="image"')
  })

  test('an unknown design keeps the JS preloads, since it has no image to put first', () => {
    const shell = SHELL.replace('</head>', '<link rel="modulepreload" crossorigin href="/assets/a.js">\n  </head>')

    expect(injectShareHead({ shell, head: headFor(null), payload: null })).toContain('modulepreload')
  })

  test('the views are in the HTML before the app loads, escaped', () => {
    const shell = SHELL.replace('<body><div id="root"></div></body>', '<body><div id="root"></div></body>')
    const html = injectShareHead({ shell, head: headFor(PAYLOAD), payload: PAYLOAD })
    const root = html.slice(html.indexOf('<div id="flp-static-share"'), html.indexOf('<div id="root">'))

    // The 3D view's poster (decorative) and the three views.
    expect(root.match(/<img /g)).toHaveLength(4)
    expect(root.match(/alt=""/g)).toHaveLength(1)
    expect(root).toContain(`src="${PAYLOAD.renders.view_front}"`)
    expect(root).toContain('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(root).not.toContain('<script')
    expect(root).toContain('By Ada &amp; co · Hoodie (Hoodie by Style3D CG, CC BY 4.0)</p>')
    expect(html).toContain('<div id="root"></div>')
  })

  test('the 3D poster sits where the app draws its 3D view, above the views', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(PAYLOAD), payload: PAYLOAD })
    const root = html.slice(html.indexOf('<div id="flp-static-share"'), html.indexOf('<div id="root">'))

    expect(SHARE_STAGE_CLASS).toBe(APP_STAGE_CLASS)
    expect(root).toContain(`<div class="${SHARE_STAGE_CLASS}"><img src="${PAYLOAD.renders.view_front}" alt=""`)
    expect(root.indexOf(SHARE_STAGE_CLASS)).toBeLessThan(root.indexOf('grid grid-cols-3 gap-3 sm:gap-4'))
  })

  test('a three-view publication (before #179) shows no sleeve row', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(PAYLOAD), payload: PAYLOAD })

    expect(html).not.toContain(SLEEVE_DETAIL_GRID_CLASS)
    expect(html).not.toContain("Wearer&#39;s")
  })

  test('sleeve views sit under the main three, smaller, labelled by the wearer\'s side; the preload stays on the front', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(WITH_SLEEVES), payload: WITH_SLEEVES })
    const root = html.slice(html.indexOf('<div id="flp-static-share"'), html.indexOf('<div id="root">'))
    const sleeveRow = root.slice(root.indexOf(SLEEVE_DETAIL_GRID_CLASS))

    expect(root.match(/<img /g)).toHaveLength(6)
    expect(root.indexOf('view=view_back')).toBeGreaterThan(0)
    expect(root.indexOf('view=view_back')).toBeLessThan(root.indexOf(SLEEVE_DETAIL_GRID_CLASS))
    // Close-ups of a sleeve, not the whole garment: three or four across, no bigger than a main view.
    expect(SLEEVE_DETAIL_GRID_CLASS).toContain('grid-cols-3')
    expect(sleeveRow.indexOf('view=view_left')).toBeGreaterThan(0)
    expect(sleeveRow.indexOf('view=view_left')).toBeLessThan(sleeveRow.indexOf('view=view_right'))
    expect(sleeveRow).toContain('Wearer&#39;s right</span>')
    expect(sleeveRow).toContain('Wearer&#39;s left</span>')
    expect(html.match(/rel="preload"/g)).toHaveLength(1)
    expect(html).toContain(`<link rel="preload" as="image" href="${WITH_SLEEVES.renders.view_front}"`)
  })

  test('on a garment without sleeves the side views are named as sides (2 Dec audit: a gown)', () => {
    const gown = { ...WITH_SLEEVES, garmentId: 'gown' }
    const html = injectShareHead({ shell: SHELL, head: headFor(gown), payload: gown })
    const sleeveRow = html.slice(html.indexOf(SLEEVE_DETAIL_GRID_CLASS), html.indexOf('<div id="root">'))

    expect(sleeveRow).toContain('Wearer&#39;s right side</span>')
    expect(sleeveRow).toContain('Wearer&#39;s left side</span>')
    expect(sleeveRow).toContain('wearer&#39;s right side"')
    expect(sleeveRow).not.toMatch(/sleeve/i)
  })

  test('a payload with sleeves round-trips; one with a malformed sleeve does not', () => {
    const docFor = (value: unknown) => ({
      getElementById: () => ({ textContent: JSON.stringify(value), remove() {} }) as unknown as HTMLElement,
    })

    expect(takeEmbeddedPublicDesign({ slug: PAYLOAD.slug, doc: docFor(WITH_SLEEVES) })).toEqual(WITH_SLEEVES)
    expect(
      takeEmbeddedPublicDesign({
        slug: PAYLOAD.slug,
        doc: docFor({ ...WITH_SLEEVES, renders: { ...WITH_SLEEVES.renders, view_left: 7 } }),
      }),
    ).toBeNull()
  })
})

describe('share page with a published look', () => {
  test('the garment leads, not the figure: the poster and the preload are its front view, and the figure follows the garment views', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(WITH_LOOKS), payload: WITH_LOOKS })
    const root = html.slice(html.indexOf('<div id="flp-static-share"'), html.indexOf('<div id="root">'))

    const front = WITH_LOOKS.renders.view_front.replace('&', '&amp;')

    expect(root).toContain(`<div class="${SHARE_STAGE_CLASS}"><img src="${front}" alt=""`)
    expect(html.match(/rel="preload"/g)).toHaveLength(1)
    expect(html).toContain(`<link rel="preload" as="image" href="${front}"`)
    expect(html).not.toContain('rel="preload" as="image" href="/api/flp/public/3f9a1c22b7e04d11/image?view=look_front')
    expect(root.indexOf('view=look_front')).toBeGreaterThan(root.indexOf('view=view_back'))
    expect(root.indexOf('view=look_back')).toBeGreaterThan(root.indexOf('view=view_back'))
    expect(root.indexOf(SLEEVE_GRID_CLASS)).toBeLessThan(root.indexOf(SLEEVE_DETAIL_GRID_CLASS))
    expect(root).toContain('On the figure</span>')
    expect(root).toContain('On the figure, back</span>')
    // Stage, two on the figure, three views, two sleeves; colourways follow the swatch in the app.
    expect(root.match(/<img /g)).toHaveLength(8)
    expect(root).not.toContain('colourway_2')
  })

  test('a publication without a look is drawn as before', () => {
    const html = injectShareHead({ shell: SHELL, head: headFor(WITH_SLEEVES), payload: WITH_SLEEVES })

    expect(html).not.toContain('On the figure')
  })

  test('a payload with looks round-trips; one with a malformed look does not', () => {
    const docFor = (value: unknown) => ({
      getElementById: () => ({ textContent: JSON.stringify(value), remove() {} }) as unknown as HTMLElement,
    })

    expect(takeEmbeddedPublicDesign({ slug: PAYLOAD.slug, doc: docFor(WITH_LOOKS) })).toEqual(WITH_LOOKS)
    expect(
      takeEmbeddedPublicDesign({ slug: PAYLOAD.slug, doc: docFor({ ...WITH_LOOKS, renders: { ...WITH_LOOKS.renders, colourway_2: 1 } }) }),
    ).toBeNull()
  })
})

describe('share page status (tester, 19 Nov: missing pages answered 200)', () => {
  const allowed = { allowed: true }

  test('a published design is 200', () => {
    expect(shareStatus({ decision: allowed, checked: true, found: true })).toBe(200)
  })

  test('a design that was looked up and is not published is 404', () => {
    expect(shareStatus({ decision: allowed, checked: true, found: false })).toBe(404)
  })

  test('a failed read stays 200, so the app can ask again and say so', () => {
    expect(shareStatus({ decision: allowed, checked: false, found: false })).toBe(200)
  })

  test('over the limit is 429, and any other refusal 503', () => {
    expect(shareStatus({ decision: { allowed: false, reason: 'limited' }, checked: false, found: false })).toBe(429)
    expect(shareStatus({ decision: { allowed: false, reason: 'unavailable' }, checked: false, found: false })).toBe(503)
  })
})

describe('the app shell (tech pass, Dec 2026)', () => {
  afterEach(() => {
    clearShellCache()
    vi.unstubAllGlobals()
  })

  test('a warm instance fetches it once per origin for a few minutes; a failed fetch is tried again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('down', { status: 503 }))
      .mockImplementation(async () => new Response(SHELL))
    vi.stubGlobal('fetch', fetchMock)

    expect(await fetchShell('https://house.test', 0)).toBeNull()
    expect(await fetchShell('https://house.test', 1)).toBe(SHELL)
    expect(await fetchShell('https://house.test', 60_000)).toBe(SHELL)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await fetchShell('https://other.test', 60_000)
    await fetchShell('https://house.test', 10 * 60_000)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://house.test/app.html',
      'https://house.test/app.html',
      'https://other.test/app.html',
      'https://house.test/app.html',
    ])
  })
})
