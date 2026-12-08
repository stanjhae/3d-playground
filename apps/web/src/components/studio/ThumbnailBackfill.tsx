import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, type ReactNode, Suspense, useEffect, useRef, useState } from 'react'

import type { DesignDocument } from '../../lib/design-document'
import { presentationView } from '../../lib/fit-camera'
import { presentedBounds } from '../../lib/presented-bounds'
import type { BackfillJob } from '../../lib/thumbnail-backfill'
import { Garment } from '../scene/Garment'
import { StudioStage } from '../scene/StudioStage'

/**
 * Draws My Studio's missing 3D card stills (`thumbnail-backfill.ts`): one
 * design at a time, each once the browser is idle and a moment after the
 * last, in a small canvas off the edge of the page. The design's latest
 * saved version (`backfillDocument`) is drawn as the share page's 3D view
 * draws it (`Garment` on the studio stage), framed as the studio frames its
 * own still (`Drawn`), and stored as that version's private still.
 *
 * The queue, the document and the upload come in as props from My Studio,
 * which has them already: this chunk is only the 3D drawing.
 */

/** Between two stills, so a run of them never holds the page for long. */
const GAP_MS = 1_200
/** After the garment's first frame: its prints and fonts land just after. */
const SETTLE_MS = 700
/** A garment that hasn't drawn by then is skipped. */
const DRAW_TIMEOUT_MS = 15_000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Prepared = { document: DesignDocument; framing: 'garment' | 'figure'; sources: string[] }

export type BackfillProps = {
  queue: { take: () => BackfillJob | null; size: () => number }
  whenIdle: () => Promise<unknown>
  prepare: (job: BackfillJob) => Promise<Prepared | null>
  upload: (still: BackfillJob & { data: string }) => Promise<unknown>
}

/** The card still's size (`DRAFT_STILL`): the canvas is the still. */
const STILL = { width: 240, height: 260 } as const

/**
 * Says when the garment has drawn its first frame, with how to take its
 * still: framed as the studio frames its own (`thumbnailFrontView`, on the
 * garment as measured) and drawn at once, so the frame is read before the
 * browser clears it. Empty when there is nothing to frame or to read.
 */
function Drawn({ onDrawn }: { onDrawn: (shoot: () => string) => void }) {
  const done = useRef(false)
  const { gl, scene, camera } = useThree()

  useFrame(() => {
    if (done.current) {
      return
    }

    done.current = true
    onDrawn(() => {
      const box = presentedBounds({ root: scene })
      const still = document.createElement('canvas')
      still.width = STILL.width
      still.height = STILL.height
      const context = still.getContext('2d')

      if (!box || !context) {
        return ''
      }

      const { position, target } = presentationView({ box, preset: 'front', aspect: STILL.width / STILL.height })
      camera.position.set(...position)
      camera.lookAt(...target)
      gl.render(scene, camera)
      // Drawn down from the device's pixels, as the studio's still is.
      context.drawImage(gl.domElement, 0, 0, STILL.width, STILL.height)
      return still.toDataURL('image/webp', 0.82)
    })
  })

  return null
}

/**
 * No WebGL, or a stage that fails: nothing more is drawn this visit (each
 * design left waits out its draw timeout) and the cards keep their flat stills.
 */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

export default function ThumbnailBackfill({ queue, whenIdle, prepare, upload }: BackfillProps) {
  const [shown, setShown] = useState<(Prepared & { key: string }) | null>(null)
  const drawn = useRef<((shoot: () => string) => void) | null>(null)

  useEffect(() => {
    let live = true

    async function draw(job: BackfillJob) {
      const prepared = await prepare(job)

      if (!prepared) {
        return
      }

      try {
        const firstFrame = new Promise<(() => string) | null>((resolve) => {
          drawn.current = (shoot) => resolve(live ? shoot : null)
          setTimeout(() => resolve(null), DRAW_TIMEOUT_MS)
        })
        setShown({ ...prepared, key: `${job.designId}:${job.seq}` })
        const shoot = await firstFrame
        await wait(SETTLE_MS)
        const still = live && shoot ? shoot() : ''

        if (still) {
          await upload({ ...job, data: still.slice(still.indexOf(',') + 1) })
        }
      } finally {
        drawn.current = null
        prepared.sources.forEach((url) => URL.revokeObjectURL(url))
      }
    }

    void (async () => {
      while (live) {
        await wait(GAP_MS)

        // Nothing due, or the page hidden (it draws no frames then): the
        // stage, and its WebGL context, goes until there is.
        if (!queue.size() || document.hidden) {
          setShown(null)
          continue
        }

        await whenIdle()
        const job = live && queue.take()

        if (job) {
          await draw(job).catch(() => undefined)
        }
      }
    })()

    return () => {
      live = false
      drawn.current?.(() => '')
    }
    // The props are module functions: fixed for the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    // Laid out, so the stage draws, but off the page's edge and out of the way.
    <div
      aria-hidden
      data-testid="thumbnail-backfill"
      className="pointer-events-none fixed top-0 -left-[10000px]"
      style={STILL}
    >
      {shown ? (
        <Quiet>
          <Canvas
            // PCF, as StudioStage sets: plain `shadows` asks three for the deprecated soft map, which warns.
            shadows="percentage"
            frameloop="demand"
            dpr={[1, 2]}
            // The studio's lens (`STUDIO_CAMERA`), which `presentationView` frames for.
            camera={{ fov: 36, near: 0.1, far: 2000 }}
          >
            <StudioStage envMode="studio" framing={shown.framing} cameraHeld>
              <Suspense fallback={null}>
                <Garment
                  key={shown.key}
                  garmentId={shown.document.garmentId}
                  document={shown.document}
                  overrides={shown.document.overrides}
                  picking={false}
                />
                <Drawn key={`${shown.key}:drawn`} onDrawn={(shoot) => drawn.current?.(shoot)} />
              </Suspense>
            </StudioStage>
          </Canvas>
        </Quiet>
      ) : null}
    </div>
  )
}
