import { describe, expect, test } from 'vitest'

import { type DrapeMessage, type DrapedMesh, runDrapeJob } from '../cloth/drape-job'
import type { PanelId } from '../design-document'
import { exportPieces } from '../export/pattern-pieces'
import { patternDxf } from '../export/pattern-dxf'
import { patternSvg } from '../export/pattern-svg'
import { patternRows } from '../export/tech-pack-spec'
import { type CanonicalPattern, type PatternTrims, checkPattern } from './pattern-document'
import { hashPattern } from './pattern-hash'
import { buildPatternScene, patternPrintUv } from './pattern-scene'
import { patternTemplateFor } from './templates'
import { pocketPieceId } from './trim-cloth'
import { setPocketPrint } from './trims'

/**
 * A pocket's print: matched to its host by default (the print runs on
 * across the pocket as if cut from the same spot), its own placement of the
 * host's print, or plain. It reaches the 3D cloth (print UVs, which stills,
 * the share page and the GLB all draw from) and the cutting files.
 */

const TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
}
const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
const pattern: CanonicalPattern = { ...tee, trims: TRIMS }
const PANEL_UV: Partial<Record<PanelId, { u0: number; v0: number; u1: number; v1: number }>> = {
  front: { u0: 0, v0: 0, u1: 0.5, v1: 0.5 },
  back: { u0: 0.5, v0: 0, u1: 1, v1: 0.5 },
}
// The front and back print in their own rectangles; the sleeves, here, take none.
const renderOf = (next: CanonicalPattern) => ({ pattern: next, renderPanels: { front: 'front', back: 'back' } as Record<string, PanelId> })

let draped: DrapedMesh | null = null

function drape() {
  if (!draped) {
    const messages: DrapeMessage[] = []
    runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
    const done = messages.at(-1)!

    if (done.type !== 'done') {
      throw new Error('no drape')
    }

    draped = done.mesh
  }

  return draped
}

/** A two-vertex "mesh": one point on the host and the same flat point on the pocket. */
function pair(x: number, y: number) {
  return { flat: Float32Array.from([x, y, x, y]), pieceOf: Uint16Array.from([0, 1]), pieceIds: ['front', pocketPieceId('pocket1')] }
}

describe('a pocket’s print', () => {
  test('is matched by default: each pocket point takes exactly the host’s print under it', () => {
    for (const [x, y] of [
      [112, 452],
      [60, 390],
      [168, 515],
    ] as const) {
      const uv = patternPrintUv({ mesh: pair(x, y), render: renderOf(pattern), panelUv: PANEL_UV })
      expect(uv[0]).toBeGreaterThanOrEqual(0)
      expect([uv[2], uv[3]]).toEqual([uv[0], uv[1]])
    }
  })

  test('matched on a real drape: the pocket covers the same atlas region as the host under it', () => {
    const mesh = drape()
    const uv = patternPrintUv({ mesh, render: renderOf(pattern), panelUv: PANEL_UV })
    const pocket = mesh.pieceIds.indexOf(pocketPieceId('pocket1'))
    const at: number[] = []

    for (let i = 0; i < mesh.pieceOf.length; i += 1) {
      if (mesh.pieceOf[i] === pocket) {
        at.push(i)
      }
    }

    expect(at.length).toBeGreaterThan(20)
    // The host's print at every pocket point, worked out as if that point were on the front.
    const host = patternPrintUv({
      mesh: { flat: Float32Array.from(at.flatMap((i) => [mesh.flat[i * 2]!, mesh.flat[i * 2 + 1]!])), pieceOf: new Uint16Array(at.length), pieceIds: ['front'] },
      render: renderOf(pattern),
      panelUv: PANEL_UV,
    })
    at.forEach((i, k) => {
      expect(uv[i * 2]).toBeCloseTo(host[k * 2]!, 6)
      expect(uv[i * 2 + 1]).toBeCloseTo(host[k * 2 + 1]!, 6)
    })
    // And it is inside the front's rectangle, a pocket-sized part of it.
    const us = at.map((i) => uv[i * 2]!)
    expect(Math.min(...us)).toBeGreaterThan(PANEL_UV.front!.u0)
    expect(Math.max(...us) - Math.min(...us)).toBeLessThan(0.5 * 0.5)
  })

  test('its own: the host’s whole print, scaled to cover the pocket and centred on it', () => {
    const own = setPocketPrint({ pattern, id: 'pocket1', print: 'own' })
    expect(own.trims?.pockets?.[0]?.print).toBe('own')
    const render = renderOf(own)
    const centre = patternPrintUv({ mesh: pair(112, 452), render, panelUv: PANEL_UV })
    // The pocket's middle shows the print's middle.
    expect(centre[2]).toBeCloseTo(0.25, 2)
    expect(centre[3]).toBeCloseTo(0.25, 2)
    // Corner to corner, the pocket spans the whole print one way (and is cropped the other).
    const lo = patternPrintUv({ mesh: pair(52, 384.5), render, panelUv: PANEL_UV })
    const hi = patternPrintUv({ mesh: pair(172, 519.5), render, panelUv: PANEL_UV })
    const spanU = (hi[2]! - lo[2]!) / 0.5
    const spanV = (hi[3]! - lo[3]!) / 0.5
    expect(Math.max(spanU, spanV)).toBeLessThanOrEqual(1.0001)
    expect(Math.min(spanU, spanV)).toBeGreaterThan(0.3)
    expect(Math.abs(spanU - 1) < 1e-3 || Math.abs(spanV - 1) < 1e-3).toBe(true)
    // The host itself is untouched.
    expect([centre[0], centre[1]]).toEqual(Array.from(patternPrintUv({ mesh: pair(112, 452), render: renderOf(pattern), panelUv: PANEL_UV }).slice(0, 2)))
  })

  test('plain: the pocket takes no ink', () => {
    const plain = setPocketPrint({ pattern, id: 'pocket1', print: 'plain' })
    const uv = patternPrintUv({ mesh: pair(112, 452), render: renderOf(plain), panelUv: PANEL_UV })
    expect([uv[2], uv[3]]).toEqual([-1, -1])
  })

  test('matched is left out of the document, so it saves and hashes as before', async () => {
    const back = setPocketPrint({ pattern: setPocketPrint({ pattern, id: 'pocket1', print: 'own' }), id: 'pocket1', print: 'matched' })
    expect(back.trims?.pockets?.[0]).not.toHaveProperty('print')
    expect(await hashPattern({ pattern: back })).toBe(await hashPattern({ pattern }))
    expect(await hashPattern({ pattern: setPocketPrint({ pattern, id: 'pocket1', print: 'own' }) })).not.toBe(await hashPattern({ pattern }))
  })

  test('the reader takes own and plain, and refuses anything else', () => {
    const problems = (print: unknown) => {
      const found: string[] = []
      checkPattern({ value: { ...tee, trims: { pockets: [{ ...TRIMS.pockets![0]!, print }] } }, path: 'pattern', panels: tee.pieces.map((piece) => piece.panel), templateId: 'tee-crew-short', report: (path) => found.push(path) })
      return found
    }
    expect(problems('own')).toEqual([])
    expect(problems('plain')).toEqual([])
    expect(problems('matched')).toEqual(['pattern.trims.pockets[0].print'])
    expect(problems('stripes')).toEqual(['pattern.trims.pockets[0].print'])
  })

  test('the 3D cloth carries it: the pocket’s print UVs are in the scene the studio, stills, share page and GLB draw', () => {
    const mesh = drape()
    const scene = buildPatternScene({ mesh, render: renderOf(pattern), panelUv: PANEL_UV, color: '#ffffff' })
    const cloth = scene.getObjectByName('body-pattern') as unknown as { geometry: { getAttribute: (name: string) => { getX: (i: number) => number } } }
    const pocket = mesh.pieceIds.indexOf(pocketPieceId('pocket1'))
    const i = mesh.pieceOf.findIndex((piece) => piece === pocket)
    expect(cloth.geometry.getAttribute('uv1').getX(i)).toBeGreaterThanOrEqual(0)
  })

  test('the cutting files say how to cut it', () => {
    const own = setPocketPrint({ pattern, id: 'pocket1', print: 'own' })
    const matchedPiece = exportPieces({ pattern }).find((piece) => piece.id === 'pocket-pocket1')!
    expect(matchedPiece.sewnOnto?.print).toBe('matched')
    const pieces = exportPieces({ pattern: own })
    expect(pieces.find((piece) => piece.id === 'pocket-pocket1')!.sewnOnto?.print).toBe('own')

    expect(patternSvg({ pieces: exportPieces({ pattern }), title: 't' })).toContain('Print matched to the front: cut from the same spot, so the print runs on across it')
    expect(patternSvg({ pieces, title: 't' })).toContain('data-pocket-print="own"')
    expect(patternDxf({ pieces, title: 't' })).toContain('Print of its own: the front print, placed on the pocket')
    const row = patternRows({ pieces }).find((entry) => entry.label === 'Pocket 1')!
    expect(row.value).toContain('print of its own')
  })
})
