import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BoxGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  InstancedMesh,
  type Material,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  RepeatWrapping,
  RGBAFormat,
} from 'three'

import type { DesignDocument } from '../../lib/design-document'
import { useEditorStore } from '../../lib/editor-store'
import { clearStudioTrims, setStudioTrims } from '../../lib/export/studio-garment'
import { DEFAULT_PANEL_UV } from '../../lib/panel-uv'
import { announce } from '../../lib/studio-announcer'
import { DEFAULT_BUTTON, type GarmentButton, type GarmentPocket, type GarmentTrims as Trims, type PanelScale, fallbackPanelScale, newTrimId, placePocketEdit, trimName } from '../../lib/trims/garment-trims'
import { findNeckline } from '../../lib/trims/neckline'
import { type BuiltPocket, FLAP_BUTTON_LIFT, buildPocket, buttonMatrix, buttonShapes, collarGeometry, onPocket, threadColorFor } from '../../lib/trims/trim-geometry'
import { EMPTY_GARMENT_TRIM_VIEW, useGarmentTrimView, useTrimPlacing, useTrimPreview } from '../../lib/trims/trim-view'
import { buildSurface } from './garment-surface'
import { createPanelPointAt } from './panel-point-at'

/**
 * Trims anywhere, dressed on a ready-made garment (`trims/garment-trims.ts`):
 * pockets, buttons and a collar from the document, laid on the model's own
 * surface through the panel ↔ 3D mapping prints use. Loaded only for a
 * design with trims, or while the Trims tool is open, so the studio's first
 * load doesn't carry it. In the studio it also measures each panel for the
 * 2D sides, places a waiting pocket or button where the garment is clicked,
 * and draws a dragged trim as it moves.
 */

const COLLAR_REFUSALS: Record<string, string> = {
  hoodie: 'The hood is sewn into this hoodie’s neckline, so there’s no open neck for a collar.',
  coat: 'This zip jacket already has its own collar.',
  jacket: 'This jacket already has its own collar.',
  suit: 'This suit already has its own collar.',
  tailored: 'This jacket already has its own collar.',
  trousers: 'Trousers have no neckline for a collar.',
}
const NO_NECK = 'This garment has no open neckline for a collar to be sewn to.'

export function collarRefusalFor({ garmentId }: { garmentId: string }) {
  return COLLAR_REFUSALS[garmentId] ?? NO_NECK
}

/** Trim such as a tee's own neckband, which a collar takes the place of. */
const OWN_COLLAR = /collar/i
/** A pocket's geometries, its flap's with them, let go. */
function disposePocket(built: BuiltPocket | null | undefined) {
  if (!built) {
    return
  }

  built.patch.dispose()
  built.lip?.dispose()
  built.shadow?.dispose()
  disposePocket(built.flap)
}

/** A soft round shadow fading from the middle: under each button. */
function roundShadowMap() {
  const size = 32
  const data = new Uint8Array(size * size * 4)

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2)
      // Full under the button (radius 1/1.55 of the square), then fading out.
      const a = d < 0.62 ? 1 : Math.max(0, 1 - (d - 0.62) / 0.38)
      data[(y * size + x) * 4 + 3] = Math.round(a * a * 150)
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat)
  texture.needsUpdate = true
  return texture
}

/** A tangent-space normal map of vertical ribs, one per repeat. */
function ribNormalMap() {
  const width = 32
  const data = new Uint8Array(width * 4)

  for (let x = 0; x < width; x += 1) {
    const slope = Math.cos((x / width) * Math.PI * 2) * 0.9
    const len = Math.hypot(slope, 1)
    data[x * 4] = Math.round(((-slope / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 1] = 128
    data[x * 4 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255)
    data[x * 4 + 3] = 255
  }

  const texture = new DataTexture(data, width, 1, RGBAFormat)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

function firstMaterial(mesh: Mesh) {
  return (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material
}

function hostColor(mesh: Mesh | undefined) {
  const material = mesh ? (firstMaterial(mesh) as MeshStandardMaterial) : null
  return material?.color ?? new Color('#f3efe6')
}

export default function GarmentTrims({
  root,
  meshes,
  toGarment,
  inkDocument,
  picking,
}: {
  root: Object3D
  meshes: readonly Mesh[]
  toGarment: readonly Matrix4[]
  inkDocument: DesignDocument
  picking: boolean
}) {
  const invalidate = useThree((state) => state.invalidate)
  const preview = useTrimPreview((state) => (picking ? state.trims : null))
  const trims: Trims | undefined = preview ?? inkDocument.trims
  // The shape and the try-on fit swap the cloth's geometry: the surface follows.
  const [geometryKey, setGeometryKey] = useState(() => meshes.map((mesh) => mesh.geometry.uuid).join())
  // The render document is new at every edit: keep the panels' UV rects while their values hold,
  // so an edit to a trim doesn't re-measure the garment.
  const rectsKey = JSON.stringify(inkDocument.panelUv ?? null)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `rectsKey` stands for the rects' values
  const rects = useMemo(() => inkDocument.panelUv ?? DEFAULT_PANEL_UV, [rectsKey])
  const printUv = inkDocument.panelUv ? 'uv1' : 'uv'

  useFrame(() => {
    const key = meshes.map((mesh) => mesh.geometry.uuid).join()

    if (key !== geometryKey) {
      setGeometryKey(key)
    }
  })

  const surface = useMemo(
    () => buildSurface({ meshes, toGarment, rects, printUv }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `geometryKey` stands for the meshes' geometry
    [geometryKey, meshes, printUv, rects, toGarment],
  )
  const scales = useMemo(() => {
    const out: Record<string, PanelScale> = {}

    for (const panel of Object.keys(rects)) {
      const measured = surface.map.scale(panel)
      const aspect = (inkDocument.panelAspects?.[panel] ?? 6 / 7) || 6 / 7
      out[panel] = measured ?? fallbackPanelScale({ aspect })
    }

    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the aspects by value, as the rects
  }, [JSON.stringify(inkDocument.panelAspects ?? null), rects, surface])
  const scaleOf = (panel: string) => scales[panel] ?? fallbackPanelScale({ aspect: 6 / 7 })
  const neckline = useMemo(() => findNeckline({ parts: surface.neckParts }), [surface])
  const collarRefusal = neckline.ok ? null : collarRefusalFor({ garmentId: inkDocument.garmentId })

  // Pockets are rebuilt only when they change, so a drag redoes one pocket a frame.
  const pocketCache = useRef(new Map<string, BuiltPocket | null>())
  useEffect(() => {
    const cache = pocketCache.current
    return () => {
      cache.forEach((built) => disposePocket(built))
      cache.clear()
    }
  }, [surface])

  const materials = useMemo(
    () => ({
      thread: new MeshStandardMaterial({ color: '#3a3128', roughness: 0.6 }),
      lip: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, side: DoubleSide }),
      button: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.05 }),
      holes: new MeshStandardMaterial({ color: '#2a241e', roughness: 0.9 }),
      buttonThread: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
      collar: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: DoubleSide }),
      // Contact shadows: black with each vertex's alpha, drawn over the cloth without hiding what's behind.
      shadow: new MeshBasicMaterial({ color: '#000000', vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      buttonShadow: new MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ribs: ribNormalMap(),
      round: roundShadowMap(),
    }),
    [],
  )
  // Each own-colour pocket's cloth, its lip and its thread, by colour.
  const pocketLooks = useRef(new Map<string, { cloth: MeshStandardMaterial; lip: MeshStandardMaterial; thread: MeshStandardMaterial }>())
  useLayoutEffect(() => {
    materials.buttonShadow.map = materials.round
    materials.buttonShadow.needsUpdate = true
  }, [materials])
  const shapes = useMemo(() => buttonShapes(), [])
  const buttonLooks = useRef(new Map<string, { body: MeshStandardMaterial; thread: MeshStandardMaterial }>())
  const dash = useMemo(() => new BoxGeometry(1, 1, 1), [])

  useEffect(
    () => () => {
      const { ribs, round, ...rest } = materials
      ribs.dispose()
      round.dispose()
      pocketLooks.current.forEach((look) => Object.values(look).forEach((material) => material.dispose()))
      pocketLooks.current.clear()
      Object.values(rest).forEach((material) => material.dispose())
      Object.values(shapes).forEach((geometry) => geometry.dispose())
      buttonLooks.current.forEach((look) => {
        look.body.dispose()
        look.thread.dispose()
      })
      buttonLooks.current.clear()
      dash.dispose()
    },
    [dash, materials, shapes],
  )

  const built = useMemo(() => {
    const group = new Group()
    group.name = 'garment-trims'
    const cache = pocketCache.current
    const keep = new Set<string>()
    const patches: { mesh: Mesh; host: Mesh }[] = []
    // Topstitching by thread colour: the garment's cloth's, or an own-colour pocket's.
    const dashes = new Map<string, Matrix4[]>()
    const pockets: GarmentPocket[] = trims?.pockets ?? []
    const flapButtons: { button: Pick<GarmentButton, 'panel' | 'x' | 'y' | 'size'>; color: string }[] = []
    let pocketCount = 0
    let stitchCount = 0
    const offCloth: string[] = []

    const lookOf = (color: string) => {
      let look = pocketLooks.current.get(color)

      if (!look) {
        look = {
          cloth: new MeshStandardMaterial({ color, roughness: 0.88 }),
          lip: new MeshStandardMaterial({ color, roughness: 0.88, side: DoubleSide }),
          thread: new MeshStandardMaterial({ color: threadColorFor(color), roughness: 0.6 }),
        }
        pocketLooks.current.set(color, look)
      }

      return look
    }

    const addPocket = (pocket: GarmentPocket, made: BuiltPocket, name: string) => {
      const host = surface.meshes[made.part]!
      const own = pocket.color ? lookOf(pocket.color) : null
      const patch = new Mesh(made.patch, own ? own.cloth : firstMaterial(host))
      patch.name = name
      patch.castShadow = host.castShadow
      patch.receiveShadow = host.receiveShadow
      group.add(patch)

      // Cut from the garment's cloth, it wears its material as that changes (`useFrame` below).
      if (!own) {
        patches.push({ mesh: patch, host })
      }

      if (made.lip) {
        const lip = new Mesh(made.lip, own ? own.lip : materials.lip)
        lip.name = `${name}-lip`
        group.add(lip)
      }

      if (made.shadow) {
        const shadow = new Mesh(made.shadow, materials.shadow)
        shadow.name = `${name}-shadow`
        shadow.renderOrder = 1
        // A shade for the screen, not a part: the model download leaves it out.
        shadow.userData.notExported = true
        group.add(shadow)
      }

      const key = pocket.color ?? 'cloth'
      dashes.set(key, [...(dashes.get(key) ?? []), ...made.dashes])
      stitchCount += made.dashes.length

      if (made.flap) {
        addPocket({ ...pocket, flap: undefined }, made.flap, `${name}-flap`)
      }

      if (made.flapButton) {
        flapButtons.push({ button: { panel: pocket.panel, x: made.flapButton.x, y: made.flapButton.y, size: made.flapButton.size }, color: DEFAULT_BUTTON.color })
      }
    }

    for (const pocket of pockets) {
      const scale = scaleOf(pocket.panel)
      const key = `${JSON.stringify(pocket)}|${scale.mmX.toFixed(2)}|${scale.mmY.toFixed(2)}`
      keep.add(key)

      if (!cache.has(key)) {
        cache.set(key, buildPocket({ pocket, scale, map: surface.map, hosts: surface.hosts }))
      }

      const made = cache.get(key)

      if (!made) {
        offCloth.push(pocket.id)
        continue
      }

      addPocket(pocket, made, `trim-${pocket.id}`)
      pocketCount += 1
    }

    // Pockets no longer drawn go.
    for (const [key, made] of cache) {
      if (!keep.has(key)) {
        disposePocket(made)
        cache.delete(key)
      }
    }

    for (const [key, matrices] of dashes) {
      if (!matrices.length) continue
      const stitches = new InstancedMesh(dash, key === 'cloth' ? materials.thread : lookOf(key).thread, matrices.length)
      matrices.forEach((matrix, k) => stitches.setMatrixAt(k, matrix))
      stitches.instanceMatrix.needsUpdate = true
      stitches.computeBoundingSphere()
      stitches.name = key === 'cloth' ? 'trim-topstitch' : `trim-topstitch-${key.slice(1)}`
      group.add(stitches)
    }

    const placed: { button: Pick<GarmentButton, 'color'>; matrix: Matrix4 }[] = []

    for (const button of trims?.buttons ?? []) {
      const raised = onPocket({ pockets, panel: button.panel, x: button.x, y: button.y, scale: scaleOf })
      const matrix = buttonMatrix({ button, map: surface.map, scale: scaleOf(button.panel), raised })

      if (matrix) {
        placed.push({ button, matrix })
      } else {
        offCloth.push(button.id)
      }
    }

    const shown = placed.length

    // A cargo pocket's flap button stands on its flap.
    for (const { button, color } of flapButtons) {
      const matrix = buttonMatrix({ button, map: surface.map, scale: scaleOf(button.panel), raised: true, lift: FLAP_BUTTON_LIFT })
      if (matrix) placed.push({ button: { color: color as `#${string}` }, matrix })
    }

    // One set of meshes per button colour, each with its own material, so the GLB carries the colours.
    const byColor = new Map<string, Matrix4[]>()
    placed.forEach(({ button, matrix }) => byColor.set(button.color, [...(byColor.get(button.color) ?? []), matrix]))

    if (placed.length) {
      // Each button's soft shadow on the cloth under it.
      const shadows = new InstancedMesh(shapes.shadow, materials.buttonShadow, placed.length)
      placed.forEach(({ matrix }, k) => shadows.setMatrixAt(k, matrix))
      shadows.instanceMatrix.needsUpdate = true
      shadows.computeBoundingSphere()
      shadows.name = 'trim-button-shadows'
      shadows.renderOrder = 1
      shadows.userData.notExported = true
      group.add(shadows)
    }

    for (const [color, matrices] of byColor) {
      let look = buttonLooks.current.get(color)

      if (!look) {
        look = { body: materials.button.clone(), thread: materials.buttonThread.clone() }
        look.body.color.set(color)
        look.thread.color.copy(threadColorFor(color))
        buttonLooks.current.set(color, look)
      }

      const parts = [
        new InstancedMesh(shapes.body, look.body, matrices.length),
        new InstancedMesh(shapes.holes, materials.holes, matrices.length),
        new InstancedMesh(shapes.thread, look.thread, matrices.length),
      ]

      parts.forEach((mesh, n) => {
        matrices.forEach((matrix, k) => mesh.setMatrixAt(k, matrix))
        mesh.instanceMatrix.needsUpdate = true
        mesh.computeBoundingSphere()
        mesh.castShadow = n === 0
        mesh.name = ['trim-buttons', 'trim-button-holes', 'trim-button-thread'][n]!
        group.add(mesh)
      })
    }

    let collar: Mesh | null = null

    if (trims?.collar && neckline.ok) {
      collar = new Mesh(collarGeometry({ loop: neckline.loop, axis: neckline.axis, style: trims.collar.style, heightMm: trims.collar.height }), materials.collar)
      collar.name = 'trim-collar'
      collar.castShadow = true
      group.add(collar)
    }

    // Trims aren't printed on, and the pickers pass through them.
    group.traverse((object) => {
      object.userData.printable = false
      object.raycast = () => {}
    })

    return { group, patches, collar, view: { pockets: pocketCount, buttons: shown, stitches: stitchCount, collar: collar !== null, offCloth } }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scaleOf` reads `scales`
  }, [dash, materials, neckline, scales, shapes, surface, trims])

  // A shirt or polo collar is knitted or woven flat; only rib gets the ribs.
  useLayoutEffect(() => {
    const style = trims?.collar?.style
    materials.collar.normalMap = style === 'shirt' ? null : materials.ribs
    materials.collar.normalScale.set(style === 'polo' ? 0.6 : 1.2, style === 'polo' ? 0.6 : 1.2)
    materials.collar.needsUpdate = true
  }, [materials, trims?.collar?.style])

  useLayoutEffect(() => {
    if (!picking) {
      return
    }

    setStudioTrims({ root: built.group })
    return () => clearStudioTrims({ root: built.group })
  }, [built, picking])

  useLayoutEffect(() => {
    root.add(built.group)
    // The garment's own neckband gives way to a collar sewn in its place.
    const hidden = built.collar ? meshes.filter((mesh) => OWN_COLLAR.test(mesh.name) && mesh.visible) : []
    hidden.forEach((mesh) => {
      mesh.visible = false
    })
    invalidate()

    return () => {
      root.remove(built.group)
      hidden.forEach((mesh) => {
        mesh.visible = true
      })
      built.group.traverse((object) => {
        if (object instanceof InstancedMesh) object.dispose()
      })
      invalidate()
    }
  }, [built, invalidate, meshes, root])

  // What it drew, and how each panel measured, for the 2D sides and the specs.
  useEffect(() => {
    if (!picking) {
      return
    }

    useGarmentTrimView.setState({ src: inkDocument.modelSrc ?? 'house', scales, collarRefusal, onCloth: (panel, x, y) => surface.map.locate(panel, x, y) !== null, ...built.view })
  }, [built, collarRefusal, inkDocument.modelSrc, picking, scales, surface])

  useEffect(() => (picking ? () => useGarmentTrimView.setState({ ...EMPTY_GARMENT_TRIM_VIEW }) : undefined), [picking])

  // A pocket wears its host's material (its fabric and print); the lip and a
  // collar left to follow the garment take its colour, as it eases in.
  useFrame(() => {
    for (const { mesh, host } of built.patches) {
      const material = firstMaterial(host)

      if (mesh.material !== material) {
        mesh.material = material
      }
    }

    const cloth = hostColor(surface.meshes[0])
    materials.lip.color.copy(cloth)

    if (built.collar) {
      const own = trims?.collar?.color
      materials.collar.color.copy(own ? new Color(own) : cloth)
    }

    const threadColor = threadColorFor(cloth)

    if (!materials.thread.color.equals(threadColor)) {
      materials.thread.color.copy(threadColor)
    }
  })

  return picking ? <PlaceOnGarment scales={scales} panelUv={inkDocument.panelUv} /> : null
}

/**
 * A pocket or button waiting to be placed goes where the garment is
 * clicked or tapped (a press that didn't turn it): the same panel point a
 * print dropped there would take.
 */
function PlaceOnGarment({ scales, panelUv }: { scales: Record<string, PanelScale>; panelUv: DesignDocument['panelUv'] }) {
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const scene = useThree((state) => state.scene)
  const kind = useTrimPlacing((state) => state.kind)

  useEffect(() => {
    if (!kind) {
      return
    }

    const element = gl.domElement
    const pointAt = createPanelPointAt({ element, camera, scene, panelUv: () => panelUv })
    let down: { x: number; y: number; at: number } | null = null
    const previousCursor = element.style.cursor
    element.style.cursor = 'copy'

    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY, at: performance.now() }
    }

    const onUp = (event: PointerEvent) => {
      const start = down
      down = null

      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6 || performance.now() - start.at > 700) {
        return
      }

      const point = pointAt(event.clientX, event.clientY)

      if (!point) {
        announce({ message: 'That’s off the garment: click on the cloth.' })
        return
      }

      const store = useEditorStore.getState()
      const id = newTrimId({ trims: store.document.trims, kind })
      const scale = scales[point.panel] ?? fallbackPanelScale({ aspect: 6 / 7 })
      const preset = useTrimPlacing.getState().preset
      const result = store.editGarmentTrims({
        edit: kind === 'pocket' ? placePocketEdit({ id, panel: point.panel, x: point.x, y: point.y, scale, preset }) : { type: 'addButton', id, panel: point.panel, x: point.x, y: point.y, scale },
      })
      useTrimPlacing.setState({ kind: null, preset: null })
      announce({ message: result.ok ? `${trimName({ trims: useEditorStore.getState().document.trims, id })} added.` : result.reason })
    }

    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointerup', onUp)

    return () => {
      element.style.cursor = previousCursor
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointerup', onUp)
    }
  }, [camera, gl, kind, panelUv, scales, scene])

  return null
}
