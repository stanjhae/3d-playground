import { describe, expect, test } from 'vitest'

import { GARMENT_IDS } from './design-schema'
import { getGarment } from './garments'
import {
  GARMENT_CATEGORIES,
  garmentCategory,
  groupByCategory,
  inPickerOrder,
  listGarmentsByCategory,
  listPlannedGarments,
  LOCKED_GARMENT_NOTE,
  PLANNED_GARMENTS,
  pickerCategories,
} from './landing-demo'

describe('garment picker', () => {
  test('Accessories has no garment yet, so the picker leaves it out rather than open on nothing (beta audit, 6 Dec)', () => {
    expect(listGarmentsByCategory({ category: 'accessories' })).toEqual([])
    expect(listPlannedGarments({ category: 'accessories' }).map((piece) => piece.label)).toEqual(['Cap', 'Tote bag', 'Beanie'])
    expect(pickerCategories().map((entry) => entry.id)).toEqual(['tops', 'dresses', 'bottoms', 'suits', 'outerwear'])
  })

  test('every category the picker offers has a garment to pick', () => {
    for (const entry of pickerCategories()) {
      expect(listGarmentsByCategory({ category: entry.id }).length, entry.id).toBeGreaterThan(0)
    }
  })

  test('planned pieces are never garments, so nothing can pick, save or vote on them', () => {
    for (const piece of PLANNED_GARMENTS) {
      expect((GARMENT_IDS as readonly string[]).includes(piece.id), piece.id).toBe(false)
    }
  })

  test('a category with a built garment lists no planned pieces', () => {
    for (const entry of GARMENT_CATEGORIES) {
      if (listGarmentsByCategory({ category: entry.id }).length > 0) {
        expect(listPlannedGarments({ category: entry.id }), entry.id).toEqual([])
      }
    }
  })

  test('dresses and suits have their own categories; Outerwear is only what goes over (2 Dec audit)', () => {
    expect(listGarmentsByCategory({ category: 'tops' }).map((garment) => garment.id)).toEqual(['tee', 'crop', 'vest', 'hoodie'])
    expect(listGarmentsByCategory({ category: 'dresses' }).map((garment) => garment.id)).toEqual(['dress', 'slip', 'overall', 'gown'])
    expect(listGarmentsByCategory({ category: 'suits' }).map((garment) => garment.id)).toEqual(['tailored', 'suit', 'mixed'])
    expect(listGarmentsByCategory({ category: 'outerwear' }).map((garment) => garment.id)).toEqual(['coat', 'bomber', 'trucker', 'field'])
  })

  test('every garment is placed on purpose: none falls back to Tops unlisted', () => {
    const ordered = inPickerOrder({ garments: GARMENT_IDS.map((id) => ({ id })) }).map((garment) => garment.id)

    // Sorting is by category first, so an unlisted garment would land last, out of its category's run.
    expect(ordered.map((garmentId) => garmentCategory({ garmentId }))).toEqual(
      [...ordered.map((garmentId) => garmentCategory({ garmentId }))].sort(
        (a, b) => GARMENT_CATEGORIES.findIndex((entry) => entry.id === a) - GARMENT_CATEGORIES.findIndex((entry) => entry.id === b),
      ),
    )
  })

  test('a list of garments sorts and groups in picker order, empty categories left out', () => {
    const garments = (['gown', 'coat', 'tee', 'suit', 'trousers', 'tailored'] as const).map((id) => ({ id }))
    expect(inPickerOrder({ garments }).map((garment) => garment.id)).toEqual(['tee', 'gown', 'trousers', 'tailored', 'suit', 'coat'])
    expect(groupByCategory({ garments }).map(({ category, garments: inCategory }) => [category.id, inCategory.map((garment) => garment.id)])).toEqual([
      ['tops', ['tee']],
      ['dresses', ['gown']],
      ['bottoms', ['trousers']],
      ['suits', ['tailored', 'suit']],
      ['outerwear', ['coat']],
    ])
  })

  test('the two suits are named by what tells them apart', () => {
    expect(getGarment({ garmentId: 'suit' }).label).toBe('Shorts suit')
    expect(getGarment({ garmentId: 'tailored' }).label).toBe('Trouser suit')
  })

  test('the locked note says why and how to switch', () => {
    expect(LOCKED_GARMENT_NOTE).toBe('Saved designs keep their garment. Start a new design to switch.')
  })
})

describe('FLV brand mark', () => {
  const files = import.meta.glob(['/public/brand/*.svg', '/public/graphics/logo-flv.svg', '/public/favicon.svg', '/public/site.webmanifest', '/index.html'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>
  const read = (path: string) => files[`/${path}`] ?? ''

  test('every brand file draws the same letters (scripts/build-brand.mjs)', () => {
    const letters = /d="(M0 0H36[^"]+)"/.exec(read('public/brand/flv-mark.svg'))?.[1]
    expect(letters).toBeDefined()
    for (const path of ['public/brand/flv-mark-mono.svg', 'public/graphics/logo-flv.svg', 'public/favicon.svg']) {
      expect(read(path), path).toContain(`d="${letters}"`)
    }
  })

  test('the mark uses the brand red, the gradient runs red to flare, and it is named', () => {
    expect(read('public/graphics/logo-flv.svg')).toContain('fill="#e0141f"')
    const mark = read('public/brand/flv-mark.svg')
    expect(mark).toMatch(/stop-color="#e0141f"[\s\S]*stop-color="#f0650e"/)
    expect(mark).toContain('<title>FLV</title>')
  })

  test('the page links the icons and the manifest names them', () => {
    const html = read('index.html')
    expect(html).toContain('href="/favicon.svg"')
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"')
    expect(html).toContain('rel="manifest" href="/site.webmanifest"')
    const manifest = JSON.parse(read('public/site.webmanifest')) as { icons: { src: string; sizes: string }[] }
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(['any', '180x180', '512x512'])
  })
})
