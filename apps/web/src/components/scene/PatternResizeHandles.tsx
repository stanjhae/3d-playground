import { useEffect, useMemo, useRef, useState } from 'react'
import type { Group } from 'three'

import type { DrapedMesh } from '../../lib/cloth/drape-job'
import { track } from '../../lib/assumption-events'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { checkEdit } from '../../lib/pattern/editor-model'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { describeTrim } from '../../lib/pattern/trims'
import { fromShare, locateOnPiece, patternTrimById, patternTrimCorners, pieceFrame, resizePatternTrimFromCorner, toShare, usePatternTrimPick } from '../../lib/pattern/trim-resize-3d'
import { announce } from '../../lib/studio-announcer'
import { patternEditAction } from '../../lib/studio-analytics'
import type { SurfaceHit, SurfaceMap } from '../../lib/trims/surface-map'
import { CornerHandles, type CornerDrag, type HandleTarget } from './CornerHandles'

type Seat = readonly [number, number, number]

/**
 * The drape's pieces as a surface `CornerHandles` can sit on: a "panel" is
 * a piece, its points shares of the piece's flat extent, each found on the
 * drape where that point of the piece hangs (`locateOnPiece`), in the
 * frame the drape stands in (`seat`).
 */
function pieceSurface({ mesh, seat }: { mesh: DrapedMesh; seat: Seat }): SurfaceMap {
  const frames = new Map<string, ReturnType<typeof pieceFrame>>()
  const frameOf = (pieceId: string) => {
    if (!frames.has(pieceId)) {
      const piece = mesh.pieceIds.indexOf(pieceId)
      frames.set(pieceId, piece < 0 ? null : pieceFrame({ flat: mesh.flat, pieceOf: mesh.pieceOf, piece }))
    }
    return frames.get(pieceId) ?? null
  }

  const locate = (panel: string, x: number, y: number): SurfaceHit | null => {
    const piece = mesh.pieceIds.indexOf(panel)
    const frame = frameOf(panel)

    if (piece < 0 || !frame) {
      return null
    }

    const [fx, fy] = fromShare(frame, x, y)
    const hit = locateOnPiece({ mesh, piece, x: fx, y: fy })

    if (!hit) {
      return null
    }

    const point: [number, number, number] = [seat[0], seat[1], seat[2]]
    const normal: [number, number, number] = [0, 0, 0]

    for (let k = 0; k < 3; k += 1) {
      for (let d = 0; d < 3; d += 1) {
        point[d]! += hit.weights[k] * mesh.positions[hit.tri[k] * 3 + d]!
        normal[d]! += hit.weights[k] * mesh.normals[hit.tri[k] * 3 + d]!
      }
    }

    // Turned away from the body's axis, whichever way the drape wound it.
    const outX = point[0] - seat[0]
    const outZ = point[2] - seat[2]
    const sign = normal[0] * outX + normal[2] * outZ < 0 ? -1 : 1
    const length = Math.hypot(normal[0], normal[1], normal[2]) || 1
    return { part: 0, tri: hit.tri, weights: hit.weights, point, normal: [(normal[0] / length) * sign, (normal[1] / length) * sign, (normal[2] / length) * sign] }
  }

  return { locate, covers: (panel, x, y) => locate(panel, x, y) !== null, scale: () => null, axis: [0, 0] }
}

/**
 * Corner handles on a drawn garment's drape for the pocket or button picked
 * in the Pattern editor (`trim-resize-3d.ts`). While a handle is held the
 * handles follow the size it would be; the drape changes once, when it is
 * let go, as one undo step.
 */
export default function PatternResizeHandles({ mesh, pattern, seat }: { mesh: DrapedMesh; pattern: CanonicalPattern; seat: Seat }) {
  const pickedId = usePatternTrimPick((state) => state.id)
  const frame = useRef<Group>(null)
  const [root, setRoot] = useState<Group | null>(null)
  const map = useMemo(() => pieceSurface({ mesh, seat }), [mesh, seat])
  const [preview, setPreview] = useState<CanonicalPattern | null>(null)
  const held = useRef<{ start: CanonicalPattern; id: string; corner: number; last: CanonicalPattern | null } | null>(null)

  useEffect(() => setRoot(frame.current), [])

  // A newer drape (or pattern) is the one to measure on.
  useEffect(() => setPreview(null), [pattern])

  const shown = preview ?? pattern
  const trim = patternTrimById({ pattern: shown, id: pickedId })
  const pieceIndex = trim ? mesh.pieceIds.indexOf(trim.piece) : -1
  const pieceBox = pieceIndex >= 0 ? pieceFrame({ flat: mesh.flat, pieceOf: mesh.pieceOf, piece: pieceIndex }) : null
  let target: HandleTarget | null = null

  if (trim && pieceBox) {
    const corners = patternTrimCorners(trim).map(([x, y]) => toShare(pieceBox, x, y)) as unknown as HandleTarget['corners']
    // A pocket, as on the sheet: its corner takes width and height apart. A button stays round.
    target = { key: `pattern-trim:${trim.id}`, panel: trim.piece, centre: toShare(pieceBox, trim.x, trim.y), corners, pivot: 'w' in trim ? 'opposite' : 'centre', free: 'w' in trim ? 'always' : false }
  }

  function onBegin(corner: number) {
    const stored = getCanonicalDocument().pattern
    held.current = stored && pickedId && patternTrimById({ pattern: stored, id: pickedId }) ? { start: stored, id: pickedId, corner, last: null } : null
  }

  function onDrag({ ratio, free }: CornerDrag) {
    const drag = held.current

    if (!drag) {
      return
    }

    const next = resizePatternTrimFromCorner({ pattern: drag.start, id: drag.id, corner: drag.corner, ratio, ...(free ? { ratioX: free.x, ratioY: free.y } : {}) })
    drag.last = next
    setPreview(next)
  }

  function onEnd({ cancelled }: { cancelled: boolean }) {
    const drag = held.current
    held.current = null

    if (!drag || cancelled || !drag.last || JSON.stringify(drag.last) === JSON.stringify(drag.start)) {
      setPreview(null)
      return
    }

    const name = describeTrim({ pattern: drag.start, id: drag.id }).split(' on ')[0] || 'The trim'
    const check = checkEdit({ pattern: drag.last })

    if (!check.ok) {
      setPreview(null)
      announce({ message: `Not applied: ${check.messages[0]}` })
      return
    }

    const what = `Resized ${name}`
    useEditorStore.getState().setPattern({ pattern: drag.last })
    void track({ name: 'pattern_edit', properties: { action: patternEditAction({ what }) } })
    const after = patternTrimById({ pattern: drag.last, id: drag.id })
    announce({ message: after ? `${name} ${'w' in after ? `${(after.w / 10).toFixed(1)} by ${(after.h / 10).toFixed(1)} cm` : `${(after.size / 10).toFixed(1)} cm across`}.` : `${what}.` })
  }

  return (
    <group ref={frame}>
      {root ? <CornerHandles map={map} frame={root} target={target} onBegin={onBegin} onDrag={onDrag} onEnd={onEnd} /> : null}
    </group>
  )
}
