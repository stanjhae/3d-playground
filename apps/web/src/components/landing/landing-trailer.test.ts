import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LANDING_COPY, studioStripItems } from '../../lib/landing-copy'
import { SKETCH, TRIMS } from '../../lib/studio-flags'
import { HERO_TRAILER, TRAILER_SECONDS, cutAt, trailerCuts, trailerSource } from './HeroTrailer'
import { LandingHeroSection } from './LandingSections'
import { SHOWCASE_DESIGNS, SHOWCASE_PICTURE, showcaseLinks } from './showcase'
import CUT from './trailer-cut.json' with { type: 'json' }

// What's baked, read the way Vite reads it (the tests have no Node types).
const PUBLIC = Object.keys(import.meta.glob('../../../public/landing/*', { query: '?url', eager: true }))
const FIXTURES = import.meta.glob<{ title: string }>('../../../e2e/fixtures/showcase/*.json', { eager: true, import: 'default' })
const baked = (path: string) => PUBLIC.includes(`../../../public${path}`)
const fixture = (id: string) => FIXTURES[`../../../e2e/fixtures/showcase/${id}.json`]

describe('the hero trailer', () => {
  it('runs 25 to 30 seconds, about two to three seconds a step, at 30 fps', () => {
    expect(TRAILER_SECONDS).toBeGreaterThanOrEqual(25)
    expect(TRAILER_SECONDS).toBeLessThanOrEqual(30)
    expect(CUT.fps).toBe(30)

    for (const cut of CUT.cuts) {
      expect(cut.seconds, cut.id).toBeGreaterThanOrEqual(1.5)
      expect(cut.seconds, cut.id).toBeLessThanOrEqual(3.2)
    }
  })

  it('opens on the finished design and covers the whole process, each with a caption', () => {
    const ids = CUT.cuts.map((cut) => cut.id)

    expect(ids[0]).toBe('finished')
    expect(ids).toEqual(
      expect.arrayContaining(['garment', 'colour', 'fabric', 'pattern', 'draw', 'text', 'graphics', 'trims', 'turn', 'shoot', 'publish', 'vote']),
    )

    for (const id of ids) {
      expect(LANDING_COPY.trailer.captions[id], id).toBeTruthy()
    }
  })

  it('finds the step on screen from the video’s time', () => {
    const cuts = trailerCuts()

    expect(cutAt({ time: 0, cuts })).toBe(0)
    expect(cutAt({ time: cuts[1]!.start - 0.01, cuts })).toBe(0)
    expect(cutAt({ time: cuts[1]!.start, cuts })).toBe(1)
    expect(cutAt({ time: TRAILER_SECONDS + 5, cuts })).toBe(cuts.length - 1)
  })

  it('has its files baked', () => {
    for (const path of [HERO_TRAILER.av1, HERO_TRAILER.h264, ...HERO_TRAILER.poster.widths.map((width) => HERO_TRAILER.poster.src(width))]) {
      expect(baked(path), path).toBe(true)
    }
  })
})

describe('the hero without the demo', () => {
  const html = renderToString(createElement(LandingHeroSection, { mode: 'static', demo: false }))

  it('shows the trailer’s poster, not the demo’s tee, pad or graphics', () => {
    expect(html).toContain('data-hero-trailer')
    expect(html).toContain(HERO_TRAILER.poster.src(720))
    expect(html).not.toContain('hero-tee-')
    expect(html).not.toContain(LANDING_COPY.hero.padLabel)
    expect(html).not.toContain(LANDING_COPY.hero.tryIt)
  })

  it('draws the poster in its place, with no entrance, so its first paint is the page’s largest (LCP)', () => {
    const column = /<div class="([^"]*)" data-hero-trailer-column/.exec(html)

    expect(column).not.toBeNull()
    expect(column![1]).not.toContain('flv-rise')
  })

  it('has the studio strip, one picture per capability', () => {
    const items = studioStripItems({ trims: true, sketch: true })

    expect(items.map((item) => item.id)).toEqual(['garments', 'colour', 'fabric', 'patterns', 'draw', 'text', 'graphics', 'trims', 'shape', 'sketch', 'shoot'])
    expect(studioStripItems({ trims: false, sketch: false }).map((item) => item.id)).not.toContain('sketch')

    // Every still is baked; the page shows those this build's flags allow.
    for (const item of items) {
      expect(baked(`/landing/studio-${item.id}.webp`), item.id).toBe(true)
    }

    for (const item of studioStripItems({ trims: TRIMS, sketch: SKETCH })) {
      expect(html).toContain(`/landing/studio-${item.id}.webp`)
    }
  })
})

describe('the trailer’s encoding', () => {
  it('fetches AV1 where the browser plays it, else H.264', () => {
    expect(trailerSource({ canPlay: (type) => (type === HERO_TRAILER.av1Type ? 'probably' : '') })).toBe(HERO_TRAILER.av1)
    expect(trailerSource({ canPlay: (type) => (type === HERO_TRAILER.av1Type ? 'maybe' : '') })).toBe(HERO_TRAILER.av1)
    expect(trailerSource({ canPlay: () => '' })).toBe(HERO_TRAILER.h264)
  })
})

describe('landing words', () => {
  it('says click, tap or add, not drop or drag, outside the demo', () => {
    const { hero, strip, steps, trailer, showcase, features } = LANDING_COPY
    const words = [hero.lead, hero.ctaNote, ...hero.proof, strip.title, ...strip.items.map((item) => item.label), JSON.stringify(steps), JSON.stringify(trailer), JSON.stringify(showcase), JSON.stringify(features)]

    for (const text of words) {
      expect(text).not.toMatch(/\b(drop|drag)/i)
    }
  })
})

describe('the showcase', () => {
  it('has varied garments, each pictured', () => {
    expect(new Set(SHOWCASE_DESIGNS.map((design) => design.garment)).size).toBeGreaterThanOrEqual(4)

    for (const design of SHOWCASE_DESIGNS) {
      expect(baked(SHOWCASE_PICTURE.src(design.id)), design.id).toBe(true)
      expect(fixture(design.id), design.id).toBeTruthy()
    }
  })

  it('links each design to its newest page on this site, and Remix through sign-in when signed out', () => {
    const profile = {
      designs: [
        { slug: 'sunday-club-old1', title: 'Sunday Club', publishedAt: '2026-12-01T00:00:00Z' },
        { slug: 'sunday-club-ab12', title: ' sunday  club', publishedAt: '2026-12-18T00:00:00Z' },
        { slug: 'something-else-cd34', title: 'Something else', publishedAt: '2026-12-18T00:00:00Z' },
      ],
    } as Parameters<typeof showcaseLinks>[0]['profile']

    const signedOut = showcaseLinks({ designs: SHOWCASE_DESIGNS, profile, signedIn: false })
    expect(Object.keys(signedOut)).toEqual(['sunday-club'])
    expect(signedOut['sunday-club']).toEqual({
      page: '/s/sunday-club-ab12',
      remix: `/sign-in?returnTo=${encodeURIComponent('/s/sunday-club-ab12?remix=1')}`,
    })
    expect(showcaseLinks({ designs: SHOWCASE_DESIGNS, profile, signedIn: true })['sunday-club']!.remix).toBe('/s/sunday-club-ab12?remix=1')
    expect(showcaseLinks({ designs: SHOWCASE_DESIGNS, profile: null, signedIn: true })).toEqual({})
  })

  it('keeps fixture titles and the showcase in step', () => {
    for (const design of SHOWCASE_DESIGNS) {
      expect(fixture(design.id)?.title).toBe(design.title)
    }
  })
})
