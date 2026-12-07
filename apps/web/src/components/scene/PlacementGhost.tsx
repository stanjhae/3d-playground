import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three'

import { startMesh } from '../../lib/pattern/body-zones'
import { usePatternBuild } from '../../lib/pattern/build-store'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'

/**
 * Pattern build, step 3: while a piece is being placed, where its drape
 * will start, drawn flat and see-through over the garment, so a turn or a
 * nudge shows in 3D before it's committed (and before the re-drape lands).
 * Loaded only with `VITE_FLP_PATTERN_BUILD`.
 */
export default function PlacementGhost({ pattern, seat }: { pattern: CanonicalPattern; seat: readonly [number, number, number] }) {
  const tool = usePatternBuild((state) => state.tool)
  const placing = usePatternBuild((state) => state.placing)
  const pending = usePatternBuild((state) => state.pending)
  const shown = pending ?? pattern
  const pieceId = placing && shown.pieces.some((piece) => piece.id === placing) ? placing : shown.pieces.at(-1)?.id
  const mesh = useMemo(() => {
    const start = tool === 'place' && pieceId ? startMesh({ pattern: shown, pieceId }) : null

    if (!start) {
      return null
    }

    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(start.positions, 3))
    geometry.setIndex(new BufferAttribute(start.indices, 1))
    const material = new MeshBasicMaterial({ color: '#c2410c', transparent: true, opacity: 0.45, side: DoubleSide, depthTest: false, wireframe: false })
    const object = new Mesh(geometry, material)
    object.name = 'pattern-placement-ghost'
    object.renderOrder = 10
    object.position.set(seat[0], seat[1], seat[2])
    return object
  }, [pieceId, seat, shown, tool])

  useEffect(
    () => () => {
      mesh?.geometry.dispose()
      ;(mesh?.material as MeshBasicMaterial | undefined)?.dispose()
    },
    [mesh],
  )

  return mesh ? <primitive object={mesh} /> : null
}
