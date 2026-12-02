import { describe, expect, test } from 'vitest'

import {
  canRecolor,
  imageForKey,
  layerImageKey,
  normalizeRecolor,
  parseImageKey,
  recolorSvg,
  svgColours,
} from './svg-recolor'

/** Recolouring a library graphic's SVG text (2 Dec). */

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="abc"><stop offset="0" stop-color="#C3161C"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>' +
  '<g fill="#1a1c22" stroke="#1a1c22" stroke-width="12"><path d="M0 0"/></g><g fill="url(#abc)"><path d="M1 1"/></g>' +
  '<rect style="fill:#c3161c;stroke: #ffffff" fill="none"/></svg>'

describe('svgColours', () => {
  test('lists each paint colour once, lowercase and in full, most used first', () => {
    expect(svgColours({ svg: SVG })).toEqual(['#c3161c', '#ffffff', '#1a1c22'])
  })

  test('ignores gradient references, none and widths', () => {
    expect(svgColours({ svg: '<svg><path fill="url(#fade)" stroke="none" stroke-width="2"/></svg>' })).toEqual([])
  })
})

describe('recolorSvg', () => {
  test('swaps every use of a colour, in attributes, stops and styles', () => {
    const out = recolorSvg({ svg: SVG, recolor: { '#c3161c': '#2b3a67', '#ffffff': '#f4ead4' } })
    expect(svgColours({ svg: out })).toEqual(['#2b3a67', '#f4ead4', '#1a1c22'])
    expect(out).toContain('stop-color="#2b3a67"')
    expect(out).toContain('fill:#2b3a67')
    expect(out).toContain('stroke: #f4ead4')
    // The gradient is still referenced by its id, untouched.
    expect(out).toContain('fill="url(#abc)"')
  })

  test('swaps each colour once, so a swap into another original is not swapped again', () => {
    const out = recolorSvg({ svg: SVG, recolor: { '#1a1c22': '#c3161c', '#c3161c': '#1a1c22' } })
    expect(out).toContain('fill="#c3161c" stroke="#c3161c"')
    expect(out).toContain('stop-color="#1a1c22"')
  })

  test('no swaps leaves the text as it was', () => {
    expect(recolorSvg({ svg: SVG, recolor: {} })).toBe(SVG)
  })
})

describe('normalizeRecolor', () => {
  test('lowercases, expands, sorts and drops swaps for the same colour', () => {
    expect(normalizeRecolor({ recolor: { '#FFF': '#000', '#1A1C22': '#1a1c22', '#abcdef': 'red' } })).toEqual({ '#ffffff': '#000000' })
    expect(Object.keys(normalizeRecolor({ recolor: { '#ffffff': '#000000', '#000001': '#111111' } })!)).toEqual(['#000001', '#ffffff'])
  })

  test('none left is null', () => {
    expect(normalizeRecolor({ recolor: { '#ffffff': '#ffffff' } })).toBeNull()
    expect(normalizeRecolor({ recolor: undefined })).toBeNull()
  })
})

describe('image keys', () => {
  test('a library SVG with swaps has its own key, read back the same', () => {
    const key = layerImageKey({ src: '/graphics/anchor.svg', recolor: { '#1a1c22': '#6b1d2a' } })
    expect(key).not.toBe('/graphics/anchor.svg')
    expect(parseImageKey({ key })).toEqual({ src: '/graphics/anchor.svg', recolor: { '#1a1c22': '#6b1d2a' } })
  })

  test('no swaps, or an upload, keeps the source as the key', () => {
    expect(layerImageKey({ src: '/graphics/anchor.svg' })).toBe('/graphics/anchor.svg')
    expect(layerImageKey({ src: 'data:image/png;base64,AAAA', recolor: { '#000000': '#ffffff' } })).toBe('data:image/png;base64,AAAA')
    expect(canRecolor({ src: '/graphics/anchor.png' })).toBe(false)
  })

  test('while new colours decode, the graphic is drawn in the ones it had', () => {
    const old = layerImageKey({ src: '/graphics/anchor.svg', recolor: { '#1a1c22': '#6b1d2a' } })
    const next = layerImageKey({ src: '/graphics/anchor.svg', recolor: { '#1a1c22': '#1f2a44' } })
    expect(imageForKey({ images: { [old]: 'old' }, key: next })).toBe('old')
    expect(imageForKey({ images: { '/graphics/anchor.svg': 'plain', [next]: 'new' }, key: next })).toBe('new')
    expect(imageForKey({ images: { '/graphics/other.svg': 'other' }, key: next })).toBeUndefined()
  })
})
