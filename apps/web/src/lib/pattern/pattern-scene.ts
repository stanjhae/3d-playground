import { BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Uint32BufferAttribute } from 'three'

import { CLOTH_AO_ATTRIBUTE } from '../apply-ink.ts'
import { disposeObjectTree } from '../dispose-object.ts'

import { BODY_LANDMARKS } from '../cloth/colliders.ts'
import type { DrapedMesh } from '../cloth/drape-job.ts'
import type { PanelId, PatternRender } from '../design-document.ts'
import { resolveTemplate } from '../template-manifest.ts'
import { expandPieces } from './mirror.ts'
import { type CanonicalPattern, FABRIC_REPEAT_MM, type PatternPocket } from './pattern-document.ts'
import { type PatternTemplate, patternTemplateFor } from './templates.ts'
import { pocketPieceId } from './trim-cloth.ts'

type UvRect = { u0: number; v0: number; u1: number; v1: number }

/**
 * Where the drape (made on the mannequin, shoulders at 1.44 m) stands in
 * the garment model's own frame: its template's collar meets the top of the
 * model, centred on it. Fixed per template, so lengthening a hem doesn't
 * move the shoulders, and the camera, try-on seat and tabs carry on as they
 * are for the model.
 */
export function patternSeat({ pattern }: { pattern: CanonicalPattern }): [number, number, number] {
  const template = patternTemplateFor({ templateId: pattern.basis.templateId, templateVersion: pattern.basis.templateVersion })
  const resolved = resolveTemplate({ id: pattern.basis.templateId, version: pattern.basis.templateVersion })
  const bounds = resolved.ok ? resolved.manifest.geometry.bounds : undefined

  if (!template || !bounds) {
    return [0, 0, 0]
  }

  const front = template.pattern.pieces.find((piece) => piece.place.anchor === 'front') ?? template.pattern.pieces[0]!
  const top = Math.max(...(front.outline ?? []).map((point) => point.y)) + front.place.offset[1]
  const collar = BODY_LANDMARKS.shoulderY + top / 1000
  return [(bounds.min[0] + bounds.max[0]) / 2, bounds.max[1] - collar, (bounds.min[2] + bounds.max[2]) / 2]
}

/**
 * Print UVs for each vertex: its piece point, placed in its panel's frame
 * (as seen from outside, which is how render panels are drawn), inside that
 * panel's atlas rectangle. A vertex whose panel has no rectangle gets
 * (−1, −1) and takes no ink.
 *
 * A pocket (`pocket:<id>`) is meshed in its host's frame, so a matched one
 * takes exactly the host's print under it and the print runs on across it.
 * One with its own print takes the whole of the host panel's print, scaled
 * to cover the pocket; a plain one takes none.
 */
export function patternPrintUv({
  mesh,
  render,
  panelUv,
  template: given,
}: {
  mesh: Pick<DrapedMesh, 'flat' | 'pieceOf' | 'pieceIds'>
  render: PatternRender
  panelUv: Partial<Record<PanelId, UvRect>>
  /** The pattern's template; looked up from its basis when not given. */
  template?: PatternTemplate | null
}): Float32Array {
  const { pattern } = render
  const template = given !== undefined ? given : patternTemplateFor({ templateId: pattern.basis.templateId, templateVersion: pattern.basis.templateVersion })
  const frames = template?.frames ?? {}
  const printFrames = template?.printFrames ?? {}
  const pieces = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece]))
  const pockets = new Map((pattern.trims?.pockets ?? []).map((pocket) => [pocketPieceId(pocket.id), pocket]))
  const out = new Float32Array(mesh.pieceOf.length * 2)

  for (let i = 0; i < mesh.pieceOf.length; i += 1) {
    const meshPiece = mesh.pieceIds[mesh.pieceOf[i]!]!
    const pocket: PatternPocket | undefined = pockets.get(meshPiece)
    const piece = pieces.get(pocket ? pocket.piece : meshPiece)
    const frame = piece ? frames[piece.panel] : undefined
    const rect = piece ? panelUv[render.renderPanels[piece.panel] ?? (piece.panel as PanelId)] : undefined

    if (!piece || !frame || !rect || pocket?.print === 'plain') {
      out[i * 2] = -1
      out[i * 2 + 1] = -1
      continue
    }

    // The print's own part of the frame, at the model's scale; the whole frame by default.
    const print = printFrames[piece.panel] ?? { x: 0, y: 0, width: frame.width, height: frame.height }
    const x = mesh.flat[i * 2]!
    const y = mesh.flat[i * 2 + 1]!
    // Cloth past the print (a lengthened sleeve, a side wrapping round)
    // takes its edge: a print never spills into another panel's part of the atlas.
    // Its own print: the panel's whole print, scaled (not stretched) to cover the pocket and centred on it.
    const cover = pocket?.print === 'own' ? Math.max(pocket.w / print.width, pocket.h / print.height) : 0
    const u = Math.min(1, Math.max(0, pocket && cover ? 0.5 + (x - pocket.x) / (print.width * cover) : (piece.panelOrigin[0] + x - print.x) / print.width))
    const v = Math.min(1, Math.max(0, pocket && cover ? 0.5 + (y - pocket.y) / (print.height * cover) : (piece.panelOrigin[1] + y - print.y) / print.height))
    out[i * 2] = rect.u0 + u * (rect.u1 - rect.u0)
    out[i * 2 + 1] = rect.v0 + v * (rect.v1 - rect.v0)
  }

  return out
}

/**
 * The draped pattern as a scene `SeatedForm` can dress like a model: one
 * double-sided cloth mesh named `body-pattern` (so a base-colour override
 * on `body` reaches it), with print UVs in `uv1` and fabric UVs in `uv`.
 */
export function buildPatternScene({
  mesh,
  render,
  panelUv,
  color,
  roughness = 0.86,
  seat,
}: {
  mesh: DrapedMesh
  render: PatternRender
  panelUv: Partial<Record<PanelId, UvRect>>
  color: string
  roughness?: number
  /** Where the drape stands; the template's model seat by default. A bake passes [0, 0, 0] to keep the mannequin's frame. */
  seat?: readonly [number, number, number]
}): Group {
  const [sx, sy, sz] = seat ?? patternSeat({ pattern: render.pattern })
  const positions = new Float32Array(mesh.positions.length)

  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = mesh.positions[i]! + sx
    positions[i + 1] = mesh.positions[i + 1]! + sy
    positions[i + 2] = mesh.positions[i + 2]! + sz
  }

  const fabricUv = new Float32Array(mesh.flat.length)

  for (let i = 0; i < fabricUv.length; i += 1) {
    fabricUv[i] = mesh.flat[i]! / FABRIC_REPEAT_MM
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(mesh.normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(fabricUv, 2))
  geometry.setAttribute('uv1', new Float32BufferAttribute(patternPrintUv({ mesh, render, panelUv }), 2))
  geometry.setIndex(new Uint32BufferAttribute(mesh.indices, 1))

  // Baked ambient occlusion, read by the cloth shader (`apply-ink.ts`): 0–1 from a byte.
  if (mesh.occlusion) {
    geometry.setAttribute(CLOTH_AO_ATTRIBUTE, new BufferAttribute(mesh.occlusion, 1, true))
  }

  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  const material = new MeshStandardMaterial({ color, roughness, metalness: 0, side: DoubleSide })
  const cloth = new Mesh(geometry, material)
  cloth.name = 'body-pattern'
  cloth.castShadow = true
  cloth.receiveShadow = true

  const root = new Group()
  root.name = 'pattern-garment'
  root.add(cloth)
  return root
}

/** Free a scene `buildPatternScene` made: its cloth's geometry and base material. */
export function disposePatternScene({ scene }: { scene: Group }) {
  disposeObjectTree({ root: scene })
}
