import { useLayoutEffect } from 'react'

import { markGarmentShown } from '../../lib/stage-status'

/**
 * Over the 3D stage while its garment loads: on a slow phone the model
 * takes seconds, and the stage was a blank grey box meanwhile (beta audit
 * P1-3). Plain DOM, so it shows before the canvas has drawn anything. It
 * fades in after a moment, so a fast load never flashes it.
 */
export function StageLoader({ label }: { label: string }) {
  return (
    <div
      className="flv-stage-loader pointer-events-none absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3"
      data-testid="stage-loader"
    >
      <p role="status" className="font-display text-xs tracking-[0.28em] text-flv-muted uppercase">
        {label}
      </p>
      <div aria-hidden className="h-0.5 w-24 overflow-hidden rounded-full bg-flv-line">
        <div className="flv-progress-indeterminate h-full w-1/3 rounded-full bg-flv-accent" />
      </div>
    </div>
  )
}

/**
 * Inside the canvas, beside the garment and in its Suspense boundary: it
 * mounts once the garment has rendered, and its layout effect is undone
 * while a new garment's model suspends the boundary again.
 */
export function GarmentShownMarker() {
  useLayoutEffect(() => {
    markGarmentShown({ shown: true })
    return () => markGarmentShown({ shown: false })
  }, [])

  return null
}
