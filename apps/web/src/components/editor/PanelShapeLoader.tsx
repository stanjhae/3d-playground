import { useGLTF } from '@react-three/drei'
import { useEffect } from 'react'

import type { DesignDocument } from '../../lib/design-document'
import { shapesFromScene, usePanelShapes } from '../../lib/panel-shape'

// The site serves the decoder itself (CSP: no CDN), as Garment.tsx sets.
useGLTF.setDecoderPath('/draco/')

/**
 * The Suspense fallback for {@link PanelShapeLoader}: while it is mounted
 * the model's shapes are on their way, so the flat sides wait for them
 * instead of painting cloth over the whole box. It unmounts when the model
 * loads, and when it fails (the error boundary replaces it).
 */
export function PanelShapePending({ modelSrc }: { modelSrc: string }) {
  useEffect(() => {
    usePanelShapes.getState().setPending({ src: modelSrc })

    return () => {
      if (usePanelShapes.getState().pending === modelSrc) {
        usePanelShapes.getState().setPending({ src: null })
      }
    }
  }, [modelSrc])

  return null
}

/**
 * Reads the side shapes when the 3D view isn't mounted (a phone's Draw
 * view). It loads the model through drei's own loader and cache, the ones
 * the 3D garment uses, so there's no second decoder and usually no second
 * download. Render it inside a Suspense boundary.
 */
export function PanelShapeLoader({
  modelSrc,
  panelUv,
}: {
  modelSrc: string
  panelUv: NonNullable<DesignDocument['panelUv']>
}) {
  const { scene } = useGLTF(modelSrc)

  useEffect(() => {
    const current = usePanelShapes.getState().src

    // A draped pattern's own shapes win over the model's.
    if (current !== modelSrc && !current?.startsWith('pattern:')) {
      usePanelShapes.getState().setShapes({ src: modelSrc, shapes: shapesFromScene({ scene, panelUv }) })
    }
  }, [modelSrc, panelUv, scene])

  return null
}
