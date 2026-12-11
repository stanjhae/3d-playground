import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, useState, type RefObject } from 'react'
import { type Group, Matrix4, type Mesh } from 'three'

import type { DesignDocument } from '../../lib/design-document'
import { scaleLandingGraphic } from '../../lib/landing-demo'
import { useLandingDemoStore } from '../../lib/landing-demo-store'
import { type PlaceableLayer, layerCornerPoints, scaleLayerByRatio } from '../../lib/layer-hit'
import { DEFAULT_PANEL_UV } from '../../lib/panel-uv'
import { CornerHandles, type HandleTarget } from './CornerHandles'
import { buildSurface } from './garment-surface'

/** The landing draws its picked logo's frame this far outside the mark (`withLandingOverlays`); the handles sit on its corners. */
const FRAME_OUTSET = 1.12

function printableMeshes(group: Group | null) {
  const found: Mesh[] = []
  group?.traverse((object) => {
    if ((object as Mesh).isMesh && object.userData.printable !== false) found.push(object as Mesh)
  })
  return found
}

/**
 * The landing tee's corner handles (`CornerHandles`): a corner drag scales
 * the picked logo about its centre, as the studio's does
 * (`scaleLayerByRatio`), within the demo's own size range
 * (`scaleLandingGraphic`, the − and + buttons' clamp).
 */
export default function LandingLogoCorners({ group, document, layerId }: { group: RefObject<Group | null>; document: DesignDocument; layerId: string }) {
  // The tee's cloth arrives after its download: the surface follows the meshes there are.
  const [meshKey, setMeshKey] = useState('')
  useFrame(() => {
    const key = printableMeshes(group.current)
      .map((mesh) => `${mesh.uuid}:${mesh.geometry.uuid}`)
      .join()

    if (key !== meshKey) {
      setMeshKey(key)
    }
  })

  const rects = document.panelUv ?? DEFAULT_PANEL_UV
  const rectsKey = JSON.stringify(rects)
  const surface = useMemo(() => {
    const root = group.current
    const meshes = printableMeshes(root)

    if (!root || meshes.length === 0) {
      return null
    }

    root.updateWorldMatrix(true, true)
    const fromRoot = new Matrix4().copy(root.matrixWorld).invert()
    const toRoot = meshes.map((mesh) => new Matrix4().multiplyMatrices(fromRoot, mesh.matrixWorld))
    return buildSurface({ meshes, toGarment: toRoot, rects, printUv: 'uv1', bare: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `meshKey` and `rectsKey` stand for the cloth and its rects
  }, [meshKey, rectsKey])

  const layer = document.layers.find((entry) => entry.id === layerId)
  const logo = layer?.kind === 'graphic' ? (layer as PlaceableLayer) : null
  const target: HandleTarget | null = logo
    ? {
        key: `logo:${logo.id}`,
        panel: logo.panel,
        centre: { x: logo.x, y: logo.y },
        corners: layerCornerPoints({ layer: logo }).map((corner) => ({
          x: logo.x + (corner.x - logo.x) * FRAME_OUTSET,
          y: logo.y + (corner.y - logo.y) * FRAME_OUTSET,
        })) as unknown as HandleTarget['corners'],
        pivot: 'centre',
      }
    : null

  const start = useRef<PlaceableLayer | null>(null)
  const frame = useRef(0)

  function setScale(scale: number) {
    cancelAnimationFrame(frame.current)
    // One write a frame: each redraws the tee's print.
    frame.current = requestAnimationFrame(() =>
      useLandingDemoStore.getState().apply((previous) => {
        const now = previous.layers.find((entry) => entry.id === layerId)
        return now && now.kind === 'graphic' && now.scale > 0 ? scaleLandingGraphic({ document: previous, layerId, factor: scale / now.scale }) : previous
      }),
    )
  }

  if (!surface || !group.current) {
    return null
  }

  return (
    <CornerHandles
      map={surface.map}
      frame={group.current}
      target={target}
      onBegin={() => {
        start.current = logo
      }}
      onDrag={({ ratio }) => {
        if (start.current) setScale(scaleLayerByRatio({ layer: start.current, ratio }).scale)
      }}
      onEnd={({ cancelled }) => {
        if (cancelled && start.current) setScale(start.current.scale)
        start.current = null
      }}
    />
  )
}
