import { type BodyZone, centredPanelOrigin, zonePlacement } from '../pattern/body-zones.ts'
import { flattenOutline } from '../pattern/bezier.ts'
import { keepsOwnFabric } from '../pattern/fabric-drape.ts'
import { mirrorOutline } from '../pattern/mirror.ts'
import type { CanonicalPattern, PatternAnchor, PatternPiece, PatternPlacement, PatternPoint } from '../pattern/pattern-document.ts'
import { PATTERN_LIMITS } from '../pattern/pattern-document.ts'
import { patternTemplateFor } from '../pattern/templates.ts'
import type { ImportedPiece } from './pieces.ts'
import type { ImportedPattern } from './read-pattern.ts'
import type { PieceRole } from './roles.ts'

/**
 * The imported pieces as the design's pattern, unsewn: each where its role
 * puts it on the body (as the garment families place theirs), printed
 * through the template's panel for that place, cut from the file's fabric
 * or the garment's own. It keeps the design's template (its print panels
 * and frames), so prints land as they would on any pattern. A sleeve or
 * hood half cut twice gets its mirror. Seams come next (`auto-sew.ts`).
 */

/** Where each piece is: its side for a sleeve or hood half, and the notches on it (a mirror shares its source's). */
export type Assembled = {
  pattern: CanonicalPattern
  /** Piece id to its role. */
  roles: Record<string, PieceRole>
  /** Piece id to its notched outline point ids. */
  notches: Record<string, string[]>
  /** Piece id to its seam hints (our own exports'). */
  pieces: Record<string, ImportedPiece>
  notes: string[]
}

type Side = 'left' | 'right'

function boxOf(outline: readonly PatternPoint[]) {
  const points = flattenOutline({ outline }).points
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** Where a piece in this role (and side) starts its drape. */
export function placementForRole({ role, side, outline }: { role: PieceRole; side: Side; outline: readonly PatternPoint[] }): PatternPlacement {
  const box = boxOf(outline)
  const centre = -Math.round((box.minX + box.maxX) / 2) + 0
  const zone: Record<Exclude<PieceRole, 'hood' | 'collar' | 'skip'>, BodyZone> = {
    front: 'front',
    back: 'back',
    sleeve: side === 'left' ? 'arm-left' : 'arm-right',
    'lower-front': 'hips',
    'lower-back': 'hips',
    other: 'front',
  }

  switch (role) {
    case 'hood':
      // Beside the head, the face opening forward, as the hoodie's halves start.
      return { anchor: side === 'left' ? 'side-left' : 'side-right', wrap: 'plane', offset: [side === 'left' ? centre - Math.round((box.maxX - box.minX) / 4) : centre + Math.round((box.maxX - box.minX) / 4), 30 - Math.round(box.minY), 130], rot: 0 }
    case 'collar':
      return { anchor: 'neck', wrap: 'cylinder', offset: [0, -Math.round(box.minY), 20], rot: 0 }
    case 'lower-back':
      return { ...zonePlacement({ zone: 'hips', outline }), anchor: 'hip-back' }
    case 'other': {
      // Off the front, clear of the body: sewn on if a seam fits, else it falls away.
      const place = zonePlacement({ zone: 'front', outline })
      return { ...place, offset: [place.offset[0], place.offset[1], 180] }
    }
    case 'skip':
      return zonePlacement({ zone: 'front', outline })
    default:
      return zonePlacement({ zone: zone[role], outline })
  }
}

const ANCHORS: Record<Exclude<PieceRole, 'skip'>, Record<Side, PatternAnchor[]>> = {
  front: { left: ['front', 'hip-front'], right: ['front', 'hip-front'] },
  back: { left: ['back', 'hip-back'], right: ['back', 'hip-back'] },
  'lower-front': { left: ['hip-front', 'front'], right: ['hip-front', 'front'] },
  'lower-back': { left: ['hip-back', 'back'], right: ['hip-back', 'back'] },
  sleeve: { left: ['arm-left', 'front'], right: ['arm-right', 'front'] },
  hood: { left: ['side-left', 'back'], right: ['side-right', 'back'] },
  collar: { left: ['neck', 'front'], right: ['neck', 'front'] },
  other: { left: ['front'], right: ['front'] },
}

/** The template's print panel for a place on the body: the panel of its own piece there. */
function panelFor({ template, role, side }: { template: CanonicalPattern; role: Exclude<PieceRole, 'skip'>; side: Side }) {
  for (const anchor of ANCHORS[role][side]) {
    const there = template.pieces.find((piece) => piece.place.anchor === anchor)

    if (there) {
      return there.panel
    }
  }

  return template.pieces[0]!.panel
}

/**
 * "Right sleeve" for a sleeve named only "Sleeve"; the file's name when it
 * already says. A name in capitals keeps them ("Right SLEEVE"): lowering
 * only its first letter made "Right sLEEVE" (pattern-maker audit, 10 Dec).
 */
export function sidedLabel(name: string, side: Side) {
  if (/\b(left|right)\b/i.test(name)) {
    return name
  }

  // A capitalised first word ("Sleeve", "Sleeve 2") reads on lower case after "Right"; anything else keeps the file's casing.
  const capitalised = /^[A-Z][a-z]/.test(name)
  return `${side === 'left' ? 'Left' : 'Right'} ${capitalised ? `${name.charAt(0).toLowerCase()}${name.slice(1)}` : name}`.slice(0, PATTERN_LIMITS.labelLength)
}

export type AssembleResult = { ok: true; assembled: Assembled } | { ok: false; message: string }

export function assemblePattern({ imported, roles, base }: { imported: ImportedPattern; roles: Record<string, PieceRole>; base: CanonicalPattern }): AssembleResult {
  const template = patternTemplateFor(base.basis)?.pattern ?? base
  const main = base.pieces.find((piece) => !keepsOwnFabric({ piece, pattern: base }))
  const fabric = main?.fabric ?? (main?.mirrorOf ? base.pieces.find((piece) => piece.id === main.mirrorOf)?.fabric : undefined)
  const kept = imported.pieces.filter((piece) => (roles[piece.key] ?? 'other') !== 'skip')
  const keptKeys = new Set(kept.map((piece) => piece.key))
  const notes: string[] = []

  if (kept.length === 0) {
    return { ok: false, message: 'Keep at least one piece.' }
  }

  // Mirrors whose source is left out stand on their own (drawn out).
  const mirrors = Object.fromEntries(Object.entries(imported.mirrors).filter(([mirror, source]) => keptKeys.has(mirror) && keptKeys.has(source)))
  const out: PatternPiece[] = []
  const placedRoles: Record<string, PieceRole> = {}
  const notches: Record<string, string[]> = {}
  const pieces: Record<string, ImportedPiece> = {}
  const taken = new Set(kept.map((piece) => piece.key))
  let sleeves = 0
  let hoods = 0

  const add = (piece: PatternPiece, role: PieceRole, source: ImportedPiece, drawn: ImportedPiece = source) => {
    out.push(piece)
    placedRoles[piece.id] = role
    // A mirror is drawn from its source's points, so it takes the source's notches.
    notches[piece.id] = drawn.notchIds
    pieces[piece.id] = source
  }
  const namedSide = (name: string): Side | null => (/\bleft\b/i.test(name) ? 'left' : /\bright\b/i.test(name) ? 'right' : null)
  const opposite = (side: Side): Side => (side === 'left' ? 'right' : 'left')

  for (const piece of kept) {
    const role = roles[piece.key] ?? 'other'

    if (role === 'skip') {
      continue
    }

    const source = mirrors[piece.key]
    const sourcePiece = source ? kept.find((entry) => entry.key === source)! : undefined
    const paired = role === 'sleeve' || role === 'hood'
    // A side the file names; else a pair's drawn piece is the right and its mirror the left. Unpaired sleeves take turns.
    const side: Side =
      namedSide(piece.name) ??
      (sourcePiece && namedSide(sourcePiece.name) ? opposite(namedSide(sourcePiece.name)!) : source ? 'left' : paired ? ((role === 'sleeve' ? sleeves++ : hoods++) % 2 === 1 ? 'left' : 'right') : 'right')
    const outline = sourcePiece ? mirrorOutline(sourcePiece.outline) : piece.outline
    const panel = panelFor({ template, role, side })
    const label = paired ? sidedLabel(piece.name, side) : piece.name
    const common = {
      id: piece.key,
      panel,
      label,
      panelOrigin: centredPanelOrigin({ pattern: template, panel, outline }),
      place: placementForRole({ role, side, outline }),
      ...((piece.material ?? fabric) ? { fabric: piece.material ?? fabric! } : {}),
    }

    if (source) {
      add({ ...common, mirrorOf: source }, role, piece, sourcePiece)
      continue
    }

    add({ ...common, outline: piece.outline, ...(piece.holes.length > 0 ? { holes: piece.holes } : {}) }, role, piece)

    // Cut twice and nothing in the file mirrors it: a sleeve or hood half gets its pair.
    const mirroredByFile = Object.values(mirrors).includes(piece.key)

    if (paired && piece.quantity >= 2 && !mirroredByFile) {
      let id = `${piece.key}Pair`.slice(0, PATTERN_LIMITS.idLength)

      for (let n = 2; taken.has(id); n += 1) {
        id = `${piece.key.slice(0, PATTERN_LIMITS.idLength - 6)}Pair${n}`
      }

      taken.add(id)
      const mirrored = mirrorOutline(piece.outline)
      const pairSide = opposite(side)
      const pairPanel = panelFor({ template, role, side: pairSide })
      add(
        {
          ...common,
          id,
          label: sidedLabel(piece.name.replace(/\b(left|right)\b\s*/i, ''), pairSide),
          panel: pairPanel,
          panelOrigin: centredPanelOrigin({ pattern: template, panel: pairPanel, outline: mirrored }),
          place: placementForRole({ role, side: pairSide, outline: mirrored }),
          mirrorOf: piece.key,
        },
        role,
        piece,
      )
      notes.push(`${piece.name} is cut twice: added its mirror for the other side.`)
    }
  }

  if (out.length > PATTERN_LIMITS.pieces) {
    return { ok: false, message: `That makes ${out.length} pieces; a pattern can have ${PATTERN_LIMITS.pieces} at most. Leave some out.` }
  }

  if (base.trims) {
    notes.push('Pockets, buttons and collar trims belonged to the old pieces, so they were taken off.')
  }

  return {
    ok: true,
    assembled: { pattern: { v: base.v, basis: base.basis, pieces: out, seams: [] }, roles: placedRoles, notches, pieces, notes },
  }
}
