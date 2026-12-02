import { describe, expect, test } from 'vitest'

import { SVG_MESSAGES, SVG_RASTER_SIDE, inspectSvg, isSvgFile, rasterSize, sizedSvg } from './svg-upload'

const svg = (attributes: string, body = '<circle cx="5" cy="5" r="4" fill="url(#g)"/>') =>
  `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${body}</svg>`

describe('SVG uploads', () => {
  test('are recognised by type or name', () => {
    expect(isSvgFile({ file: { type: 'image/svg+xml' } })).toBe(true)
    expect(isSvgFile({ file: { type: '', name: 'Logo.SVG' } })).toBe(true)
    expect(isSvgFile({ file: { type: 'image/png', name: 'logo.png' } })).toBe(false)
  })

  test('a plain drawing is safe and sized from its width and height, viewBox or both', () => {
    expect(inspectSvg({ text: svg('width="200" height="100"') })).toEqual({ ok: true, width: 200, height: 100 })
    expect(inspectSvg({ text: svg('viewBox="0 0 30 60"') })).toEqual({ ok: true, width: 30, height: 60 })
    expect(inspectSvg({ text: svg('width="120" viewBox="0 0 30 60"') })).toEqual({ ok: true, width: 120, height: 240 })
    expect(inspectSvg({ text: svg('width="1in" height="2.54cm"') })).toEqual({ ok: true, width: 96, height: 96 })
    // Exported files often carry a doctype; one without declarations is fine.
    expect(inspectSvg({ text: `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">${svg('width="2" height="2"')}` }).ok).toBe(true)
    expect(inspectSvg({ text: svg('width="2" height="2"', '<use href="#a"/><a xlink:href="#b"/>') }).ok).toBe(true)
  })

  test('anything that runs or reaches outside the file is refused', () => {
    const unsafe = [
      '<script>alert(1)</script>',
      '<foreignObject><div/></foreignObject>',
      '<image href="https://example.test/a.png"/>',
      '<image xlink:href="data:image/png;base64,AAAA"/>',
      '<use href="other.svg#a"/>',
      '<rect onload="alert(1)"/>',
      '<rect style="fill:url(https://example.test/x)"/>',
      '<style>@import url(x.css);</style>',
      '<a href="javascript:alert(1)"><rect/></a>',
    ]

    for (const body of unsafe) {
      expect(inspectSvg({ text: svg('width="10" height="10"', body) }), body).toEqual({ ok: false, message: SVG_MESSAGES.unsafe })
    }

    expect(inspectSvg({ text: `<!DOCTYPE svg [<!ENTITY a "aaaa">]>${svg('width="2" height="2"')}` }).ok).toBe(false)
  })

  test('one without a size, or not an SVG at all, says so', () => {
    expect(inspectSvg({ text: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' })).toEqual({ ok: false, message: SVG_MESSAGES.noSize })
    expect(inspectSvg({ text: svg('width="0" height="10"') })).toEqual({ ok: false, message: SVG_MESSAGES.noSize })
    expect(inspectSvg({ text: '<html></html>' })).toEqual({ ok: false, message: SVG_MESSAGES.unreadable })
  })

  test('is drawn with its long side at the raster size, within the upload limit', () => {
    expect(rasterSize({ width: 200, height: 100 })).toEqual({ width: SVG_RASTER_SIDE, height: SVG_RASTER_SIDE / 2 })
    expect(Math.max(...Object.values(rasterSize({ width: 1, height: 3 })))).toBe(SVG_RASTER_SIDE)
    expect(SVG_RASTER_SIDE).toBeLessThanOrEqual(4096)
  })

  test('is given the raster size, and a viewBox when it had none, so it scales', () => {
    const sized = sizedSvg({ text: svg('width="20" height="10"'), own: { width: 20, height: 10 }, size: { width: 400, height: 200 } })

    expect(sized).toContain('<svg width="400" height="200" viewBox="0 0 20 10"')
    expect(sized).not.toContain('width="20"')
    expect(sizedSvg({ text: svg('viewBox="0 0 3 6"'), own: { width: 3, height: 6 }, size: { width: 5, height: 10 } })).toContain(
      '<svg width="5" height="10" xmlns',
    )
  })
})
