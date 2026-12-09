import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { exportCredit } from '../licence-credit'
import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { garmentGlb } from './garment-glb'
import { patternDxf } from './pattern-dxf'
import { exportPieces } from './pattern-pieces'
import { patternSvg } from './pattern-svg'
import { techPackPdf } from './tech-pack'
import type { SpecSection } from './tech-pack-spec'

/**
 * Every download carries who made it and what it allows (FLV2-05, FLV2-11):
 * the GLB's `asset`, a DXF style annotation, SVG metadata and the spec
 * sheet's header. Only a live publication names anyone.
 */

const ORIGIN = 'https://flv.example'
const PUBLISHED = { slug: 'oxblood-tee-k3f9', status: 'published', displayName: 'Mina Okafor', licence: 'cc_by_4' } as const

describe('exportCredit', () => {
  test('a published design credits its public name, licence, deed and share page', () => {
    expect(exportCredit({ publication: PUBLISHED, year: 2026, origin: ORIGIN })).toEqual({
      copyright: '© 2026 Mina Okafor, CC BY 4.0',
      creator: 'Mina Okafor',
      licence: 'cc_by_4',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      source: 'https://flv.example/s/oxblood-tee-k3f9',
    })
  })

  test('a link-only design is credited, but its private link is never written into the file', () => {
    const credit = exportCredit({ publication: { ...PUBLISHED, status: 'unlisted', licence: 'all_rights_reserved' }, year: 2026, origin: ORIGIN })
    expect(credit).toEqual({ copyright: '© 2026 Mina Okafor, all rights reserved', creator: 'Mina Okafor', licence: 'all_rights_reserved' })
    expect(JSON.stringify(credit)).not.toContain(PUBLISHED.slug)
  })

  test('all rights reserved has no deed', () => {
    const credit = exportCredit({ publication: { ...PUBLISHED, licence: 'all_rights_reserved' }, year: 2026, origin: ORIGIN })
    expect(credit.copyright).toBe('© 2026 Mina Okafor, all rights reserved')
    expect(credit).not.toHaveProperty('licenceUrl')
  })

  test('an unpublished design names nobody and reserves all rights', () => {
    const expected = { copyright: '© 2026 the designer, all rights reserved', creator: null, licence: 'all_rights_reserved' }
    expect(exportCredit({ publication: null, year: 2026, origin: ORIGIN })).toEqual(expected)
    // A revoked publication's old name and licence are not used.
    expect(exportCredit({ publication: { ...PUBLISHED, status: 'revoked' }, year: 2026, origin: ORIGIN })).toEqual(expected)
  })

  test('a publication without a public name is "the designer", with its licence', () => {
    const credit = exportCredit({ publication: { ...PUBLISHED, displayName: '  ', licence: 'cc_by_nc_4' }, year: 2027, origin: ORIGIN })
    expect(credit).toMatchObject({ copyright: '© 2027 the designer, CC BY-NC 4.0', creator: null, source: `${ORIGIN}/s/${PUBLISHED.slug}` })
  })

  test('a server from before licences reads as all rights reserved', () => {
    const { licence: _licence, ...older } = PUBLISHED
    expect(exportCredit({ publication: older, year: 2026, origin: ORIGIN }).licence).toBe('all_rights_reserved')
  })
})

/** The GLB's JSON chunk: 12 bytes of header, then the chunk's length and type. */
function glbJson(glb: ArrayBuffer) {
  const view = new DataView(glb)
  const length = view.getUint32(12, true)
  return JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length))) as { asset: Record<string, unknown> }
}

describe('downloads carry the credit', () => {
  // GLTFExporter writes the binary file through FileReader, which Node lacks.
  beforeAll(() => {
    vi.stubGlobal(
      'FileReader',
      class {
        result: ArrayBuffer | null = null
        onloadend: (() => void) | null = null
        readAsArrayBuffer(blob: Blob) {
          void blob.arrayBuffer().then((buffer) => {
            this.result = buffer
            this.onloadend?.()
          })
        }
      },
    )
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  const credit = exportCredit({ publication: PUBLISHED, year: 2026, origin: ORIGIN })
  const pieces = exportPieces({ pattern: fixtureTeePattern() })

  test('GLB: asset.copyright and asset.extras', async () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#7a1f2b' }))
    mesh.name = 'body'
    const atlas = { width: 1, height: 1 } as HTMLCanvasElement
    const { asset } = glbJson(await garmentGlb({ meshes: [mesh], atlas, credit }))

    expect(asset.copyright).toBe('© 2026 Mina Okafor, CC BY 4.0')
    expect(asset.extras).toEqual({
      creator: 'Mina Okafor',
      licence: 'cc_by_4',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      source: 'https://flv.example/s/oxblood-tee-k3f9',
    })
    // The exporter's own fields stay.
    expect(asset.version).toBe('2.0')
  })

  test('GLB of a link-only design: no source in asset.extras', async () => {
    const unlisted = exportCredit({ publication: { ...PUBLISHED, status: 'unlisted', licence: 'all_rights_reserved' }, year: 2026, origin: ORIGIN })
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
    const { asset } = glbJson(await garmentGlb({ meshes: [mesh], atlas: { width: 1, height: 1 } as HTMLCanvasElement, credit: unlisted }))
    expect(asset.extras).toEqual({ creator: 'Mina Okafor', licence: 'all_rights_reserved' })
  })

  test('GLB without a credit is as before', async () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
    const { asset } = glbJson(await garmentGlb({ meshes: [mesh], atlas: { width: 1, height: 1 } as HTMLCanvasElement }))
    expect(asset).not.toHaveProperty('copyright')
  })

  test('DXF: a style annotation in plain ASCII', () => {
    const dxf = patternDxf({ pieces, title: 'Tee', copyright: credit.copyright })
    expect(dxf).toContain('Annotation: (c) 2026 Mina Okafor, CC BY 4.0')
    expect([...dxf].every((char) => char.charCodeAt(0) < 128)).toBe(true)
  })

  test('SVG: metadata and the description', () => {
    const svg = patternSvg({ pieces, title: 'Tee', copyright: '© 2026 A & B, CC BY 4.0' })
    expect(svg).toContain('<metadata>© 2026 A &#38; B, CC BY 4.0</metadata>')
    expect(svg).toMatch(/<desc>[^<]*© 2026 A &#38; B, CC BY 4\.0\.<\/desc>/)
    expect(patternSvg({ pieces, title: 'Tee' })).not.toContain('<metadata>')
  })

  test('PDF: "Designer:" in the header only when there is a name', () => {
    const decode = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)
    const sections: SpecSection[] = [{ title: 'Garment', rows: [{ label: 'Fabric', value: 'Jersey' }] }]
    const sheet = ({ designer }: { designer: string | null }) =>
      decode(techPackPdf({ title: 'Tee', date: new Date('2026-12-09T00:00:00Z'), views: [], sides: null, sections, pieces: [], designer }))
    expect(sheet({ designer: 'Mina Okafor' })).toContain('(Designer: Mina Okafor) Tj')
    const unnamed = sheet({ designer: null })
    expect(unnamed).not.toContain('Designer:')
  })
})
