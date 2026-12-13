import { useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PerspectiveCamera, Vector3 } from 'three'

import { type Box, type FittedView, PHONE_STAGE_FILL, PHONE_STAGE_SIDE_FILL, sameBox, stageView, type StageInsets, type Vec3 } from '../../lib/fit-camera'
import { presentedBounds, presentedOutline } from '../../lib/presented-bounds'
import { captureFov, type CameraPresetName, viewDirection } from '../../lib/studio-camera'

/**
 * The studio's live stage frames what it shows (beta audit, 6 Dec): the
 * garment, or the figure wearing it, measured as drawn (`presentedBounds`),
 * whole, centred and the same size in the stage whatever the garment and
 * whatever the stage's shape (the side panel, a phone's sheet, the narrow 3D
 * pane beside the flat sides). Switching garment left the camera where the
 * last one needed it: the vest's top cut off, the trousers small.
 */

/** Marks chrome laid over the stage (the view bar, the flat sides button): the garment is framed clear of it. */
export const STAGE_OVERLAY = 'data-stage-overlay'

/** How often the stage is measured (ms): a model loads, a figure arrives, a shape slider moves. */
const MEASURE_EVERY_MS = 400
/** Room left between the garment and chrome over the stage (CSS px). */
const OVERLAY_GAP = 8

/** The share of the canvas's height that chrome over its top and bottom edges takes. */
function overlayInsets(canvas: HTMLCanvasElement): StageInsets {
  const stage = canvas.getBoundingClientRect()
  const insets = { top: 0, bottom: 0 }

  if (stage.height <= 0) {
    return insets
  }

  for (const overlay of document.querySelectorAll(`[${STAGE_OVERLAY}]`)) {
    const rect = overlay.getBoundingClientRect()

    // Off the stage, or not drawn.
    if (rect.height === 0 || rect.right <= stage.left || rect.left >= stage.right || rect.bottom <= stage.top || rect.top >= stage.bottom) {
      continue
    }

    if (rect.top + rect.height / 2 > stage.top + stage.height / 2) {
      insets.bottom = Math.max(insets.bottom, (stage.bottom - rect.top + OVERLAY_GAP) / stage.height)
    } else {
      insets.top = Math.max(insets.top, (rect.bottom - stage.top + OVERLAY_GAP) / stage.height)
    }
  }

  return insets
}

const sameInsets = (a: StageInsets, b: StageInsets) => Math.abs(a.top - b.top) < 0.005 && Math.abs(a.bottom - b.bottom) < 0.005

/** How a measure is framed: clear of the chrome, and on a phone by the garment's outline, closer. */
function framing({ insets, outline }: { insets: StageInsets; outline: Vec3[] | null }) {
  return outline ? { insets, outline, fill: PHONE_STAGE_FILL, sideFill: PHONE_STAGE_SIDE_FILL } : { insets }
}

/**
 * The fitted camera for `preset` while `active`, null until something is
 * measured (the preset seats stand in). `reframe` names what is shown (the
 * garment, the figure): when it changes, the stage is framed afresh, even
 * when the camera was turned by hand; until then a hand turn or zoom keeps
 * the camera where the hand left it.
 */
export function useStageFit({
  active,
  preset,
  free,
  reframe,
  phone = false,
}: {
  active: boolean
  /** The view the camera is seated for (Orbit's is the 3/4). */
  preset: CameraPresetName
  /** The camera is the orbit's (Orbit, or let go by hand), not seated by a view. */
  free: boolean
  reframe: string
  /**
   * A phone's stage (`StudioCamera`'s `phoneStage`): framed by the garment's
   * outline, with a small margin (`PHONE_STAGE_FILL`), so it fills what the
   * stage leaves at any height. Wider stages keep the box and its margins.
   */
  phone?: boolean
}) {
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const canvas = useThree((state) => state.gl.domElement)
  const size = useThree((state) => state.size)
  const controls = useThree((state) => state.controls) as { target: Vector3; addEventListener?: (type: string, listener: () => void) => void; removeEventListener?: (type: string, listener: () => void) => void } | null
  const invalidate = useThree((state) => state.invalidate)
  const [measured, setMeasured] = useState<{ box: Box; insets: StageInsets; outline: Vec3[] | null } | null>(null)
  const handled = useRef(false)

  // What is shown changed: frame it afresh, whatever the hand did to the last one.
  useEffect(() => {
    handled.current = false
  }, [reframe])

  useEffect(() => {
    if (!controls?.addEventListener) {
      return
    }

    const onStart = () => {
      handled.current = true
    }
    controls.addEventListener('start', onStart)
    return () => controls.removeEventListener?.('start', onStart)
  }, [controls])

  useEffect(() => {
    if (!active) {
      return
    }

    const measure = () => {
      const box = presentedBounds({ root: scene, wholeFigure: true })
      const insets = overlayInsets(canvas)
      setMeasured((last) => {
        if (!box || (last && sameBox(last.box, box) && sameInsets(last.insets, insets) && Boolean(last.outline) === phone)) {
          return last
        }
        // The outline is read again only when the box moved: it walks every vertex.
        const outline = !phone ? null : last?.outline && sameBox(last.box, box) ? last.outline : presentedOutline({ root: scene })
        return { box, insets, outline }
      })
    }
    measure()
    const timer = window.setInterval(measure, MEASURE_EVERY_MS)
    return () => window.clearInterval(timer)
    // The stage's size changes its chrome's share of it.
  }, [active, canvas, phone, reframe, scene, size.height, size.width])

  const aspect = size.width / Math.max(1, size.height)
  const views = useMemo(() => {
    if (!active || !measured) {
      return null
    }

    const fov = captureFov({ aspect })
    const at = (name: CameraPresetName) => stageView({ box: measured.box, direction: viewDirection({ preset: name }), fov, aspect, ...framing(measured) })
    return { seat: at(preset), centre: at('threeQuarter') }
  }, [active, aspect, measured, preset])

  // A free camera (Orbit, or let go by hand) not yet turned since this was
  // shown is framed too, from where it looks now.
  useEffect(() => {
    if (!views || !free || handled.current || !controls) {
      return
    }

    const fitted: FittedView = stageView({
      box: measured!.box,
      direction: [camera.position.x - controls.target.x, camera.position.y - controls.target.y, camera.position.z - controls.target.z],
      fov: captureFov({ aspect }),
      aspect,
      ...framing(measured!),
    })
    camera.position.set(...fitted.position)
    controls.target.set(...fitted.target)
    camera.lookAt(...fitted.target)
    invalidate()
    // Only a new measure or shape reframes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views])

  return views
}
