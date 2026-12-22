import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type PerspectiveCamera, Vector3 } from 'three'

import { type Box, type FittedView, PHONE_STAGE_FILL, PHONE_STAGE_SIDE_FILL, sameBox, stageView, type StageInsets, type Vec3 } from '../../lib/fit-camera'
import { presentedBounds, presentedOutline } from '../../lib/presented-bounds'
import { captureFov, type CameraPresetName, viewDirection } from '../../lib/studio-camera'
import { endClothGlide, GLIDE_REACH, glideView, useClothGlide } from '../../lib/studio-camera-glide'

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
  // A free camera framed from where it looked (below): its aim is the middle it turns about.
  const [freeCentre, setFreeCentre] = useState<FittedView | null>(null)
  const handled = useRef(false)

  // What is shown changed: frame it afresh, whatever the hand did to the last one.
  useEffect(() => {
    handled.current = false
  }, [reframe])

  useEffect(() => {
    if (!controls?.addEventListener) {
      return
    }

    // A hand on the garment ends the glide to the chest, and no tap starts one under it.
    const onStart = () => {
      handled.current = true
      endClothGlide()
      useClothGlide.setState({ turning: true })
    }
    const onEnd = () => useClothGlide.setState({ turning: false })
    controls.addEventListener('start', onStart)
    controls.addEventListener('end', onEnd)
    return () => {
      controls.removeEventListener?.('start', onStart)
      controls.removeEventListener?.('end', onEnd)
      onEnd()
    }
  }, [controls])

  // A view picked, or another garment, is framed whole.
  useEffect(() => endClothGlide, [preset, reframe])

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
  // Orbit turns about the middle it was framed round. The 3/4 view's aim is
  // centred for the 3/4 direction only: on a phone it is slid across to centre
  // that view's outline, so Orbit picked from Front or a sleeve eased its pivot
  // there and swung the tee sideways, a sleeve 8 px from the stage's edge
  // (client review, 21 Dec).
  const centred = useMemo(() => (views && free && freeCentre ? { seat: views.seat, centre: freeCentre } : views), [free, freeCentre, views])
  const near = useClothGlide((state) => state.near)
  const glide = useMemo(
    () => (centred && measured && near ? { seat: glideView({ view: centred.seat, box: measured.box }), centre: glideView({ view: centred.centre, box: measured.box }) } : null),
    [centred, measured, near],
  )
  useFreeGlide({ glide: free ? glide : null, free })

  // A view picked, or another garment shown, forgets the middle Orbit was framed round.
  useEffect(() => {
    if (!free) {
      setFreeCentre(null)
    }
  }, [free, reframe])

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
    setFreeCentre(fitted)
    invalidate()
    // Only a new measure or shape reframes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views])

  // A view holds its seat by easing to it, so a nearer seat is the whole glide there.
  return glide ?? centred
}

/** The share of the way left that a glide covers in a second, as `StudioCamera` eases to a seat. */
const GLIDE_RATE = 4

/**
 * The glide for a free camera (Orbit), which no seat holds: the orbit's
 * distance eases in along the way it looks, and back out when the glide ends
 * untouched. `StudioCamera` eases the aim itself, to the centre given above.
 * Stands down the moment the orbit is in hand.
 */
function useFreeGlide({ glide, free }: { glide: { centre: FittedView } | null; free: boolean }) {
  const camera = useThree((state) => state.camera)
  const controls = useThree((state) => state.controls) as { target: Vector3 } | null
  const invalidate = useThree((state) => state.invalidate)
  const turning = useClothGlide((state) => state.turning)
  // Where the orbit was before it came in, and where it is going.
  const rest = useRef<number | null>(null)
  const goal = useRef<number | null>(null)
  const near = glide !== null

  useEffect(() => {
    if (turning || !free) {
      rest.current = null
      goal.current = null
      return
    }

    if (!controls) {
      return
    }

    if (near) {
      rest.current ??= camera.position.distanceTo(controls.target)
      goal.current = rest.current * GLIDE_REACH
    } else if (rest.current !== null) {
      goal.current = rest.current
      rest.current = null
    }

    invalidate()
  }, [camera, controls, free, invalidate, near, turning])

  useFrame((_, delta) => {
    if (goal.current === null || !controls) {
      return
    }

    const offset = OFFSET.subVectors(camera.position, controls.target)
    const distance = offset.length()
    const next = distance + (goal.current - distance) * Math.min(1, Math.min(delta, 1 / 30) * GLIDE_RATE)
    camera.position.copy(controls.target).add(offset.setLength(next))

    if (Math.abs(goal.current - next) < 1e-3) {
      goal.current = null
    } else {
      invalidate()
    }
  })
}

const OFFSET = new Vector3()
