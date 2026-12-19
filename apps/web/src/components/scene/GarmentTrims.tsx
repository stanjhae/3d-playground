import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BoxGeometry,
  type BufferGeometry,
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
  Raycaster,
  RepeatWrapping,
  RGBAFormat,
  Vector3,
} from 'three'

import type { DesignDocument } from '../../lib/design-document'
import { useEditorStore } from '../../lib/editor-store'
import { clearStudioTrims, setStudioTrims } from '../../lib/export/studio-garment'
import { DEFAULT_PANEL_UV } from '../../lib/panel-uv'
import { announce } from '../../lib/studio-announcer'
import { DEFAULT_BUTTON, type GarmentButton, type GarmentPocket, type GarmentTrims as Trims, type PanelScale, type PlacedTrim, type TrimEdit, editTrims, fallbackPanelScale, newTrimId, placedTrims, trimCornerPoints, trimName } from '../../lib/trims/garment-trims'
import { type BuiltFitting, buildFitting, disposeFitting, eyeletShapes } from '../../lib/trims/fitting-geometry'
import { placeTrim } from '../trims/trim-scale'
import { findCuffs, findHem, findNeckline } from '../../lib/trims/neckline'
import { patchArtKey, patchArtTexture } from '../../lib/trims/patch-art'
import { garmentHasSleeves } from '../../lib/garments'
import { type BuiltPocket, FLAP_BUTTON_LIFT, bandGeometry, buildPocket, buttonMatrix, buttonShapes, collarGeometry, onPocket, studShapes, threadColorFor } from '../../lib/trims/trim-geometry'
import { reachOnSurface, type SurfaceMap } from '../../lib/trims/surface-map'
import { TAP_SLOP_PX, type TrimOnScreen, isTap, pickTrimOnScreen } from '../../lib/trims/trim-tap-pick'
import { clearSurfaceGuides, showSurfaceGuides } from '../../lib/selection-frame-store'
import { moveWithTwin, snapTrim, trimAnchors } from '../trims/trim-placement'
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

/** Why a garment takes no ribbed cuffs: it has no sleeves, or its sleeve ends aren't open edges. */
export function cuffsRefusalFor({ garmentId, found }: { garmentId: string; found: boolean }) {
  if (!garmentHasSleeves({ garmentId })) return 'This garment has no sleeves for cuffs.'
  return found ? null : 'This garment’s sleeve ends are finished all round, so there’s no open edge for a cuff.'
}

/** Why a garment takes no ribbed hem band. */
export function hemRefusalFor({ garmentId, found }: { garmentId: string; found: boolean }) {
  if (garmentId === 'trousers') return 'Trousers have legs, not a hem round the body, for a hem band.'
  return found ? null : 'This garment’s hem is finished all round, so there’s no open edge for a hem band.'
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
  built.art?.dispose()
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
  const sleeved = garmentHasSleeves({ garmentId: inkDocument.garmentId })
  // Sleeve ends and the hem, for ribbed bands: looked for only once a band is asked for or the tool is open.
  const wantsBands = picking || Boolean(trims?.cuffs || trims?.hem)
  const cuffEdges = useMemo(() => (wantsBands && sleeved ? findCuffs({ parts: surface.neckParts }) : null), [sleeved, surface, wantsBands])
  const hemEdge = useMemo(() => (wantsBands && inkDocument.garmentId !== 'trousers' ? findHem({ parts: surface.neckParts }) : null), [inkDocument.garmentId, surface, wantsBands])
  const cuffsRefusal = cuffsRefusalFor({ garmentId: inkDocument.garmentId, found: Boolean(cuffEdges?.ok) })
  const hemRefusal = hemRefusalFor({ garmentId: inkDocument.garmentId, found: Boolean(hemEdge?.ok) })

  // Pockets are rebuilt only when they change, so a drag redoes one pocket a frame.
  const pocketCache = useRef(new Map<string, BuiltPocket | null>())
  const fittingCacheRef = useRef(new Map<string, BuiltFitting | null>())
  useEffect(() => {
    const cache = pocketCache.current
    const fittings = fittingCacheRef.current
    return () => {
      cache.forEach((built) => disposePocket(built))
      cache.clear()
      fittings.forEach((built) => disposeFitting(built))
      fittings.clear()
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
      // Eyelets, cord tips, a zip's slider, pull, stops and metal teeth: brushed nickel.
      metal: new MeshStandardMaterial({ color: '#c4c6c9', roughness: 0.32, metalness: 0.85 }),
      eyeletHole: new MeshStandardMaterial({ color: '#1e1b18', roughness: 0.9 }),
      // An eyelet is darker than a zip's pull, so its ring reads on pale cloth.
      eyelet: new MeshStandardMaterial({ color: '#8d9096', roughness: 0.28, metalness: 0.9 }),
      // Ribbed cuffs and hem band: knit, as a rib collar.
      cuffs: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: DoubleSide }),
      hem: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: DoubleSide }),
      ribs: ribNormalMap(),
      round: roundShadowMap(),
    }),
    [],
  )
  // A patch's words or graphic, by what they are and the patch's size.
  const artLooks = useRef(new Map<string, MeshStandardMaterial>())
  const [artReady, setArtReady] = useState(0)
  // Rivets' and snaps' metal, by finish.
  const studLooks = useRef(new Map<string, MeshStandardMaterial>())
  const studs = useMemo(() => studShapes(), [])
  // Each own-colour pocket's cloth, its lip and its thread, by colour.
  const pocketLooks = useRef(new Map<string, { cloth: MeshStandardMaterial; lip: MeshStandardMaterial; thread: MeshStandardMaterial; cord: MeshStandardMaterial; teeth: MeshStandardMaterial }>())
  useLayoutEffect(() => {
    materials.buttonShadow.map = materials.round
    materials.buttonShadow.needsUpdate = true
  }, [materials])
  const shapes = useMemo(() => buttonShapes(), [])
  const eyelet = useMemo(() => eyeletShapes(), [])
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
      Object.values(eyelet).forEach((geometry) => geometry.dispose())
      buttonLooks.current.forEach((look) => {
        look.body.dispose()
        look.thread.dispose()
      })
      buttonLooks.current.clear()
      artLooks.current.forEach((material) => {
        material.map?.dispose()
        material.dispose()
      })
      artLooks.current.clear()
      studLooks.current.forEach((material) => material.dispose())
      studLooks.current.clear()
      Object.values(studs).forEach((geometry) => geometry.dispose())
      dash.dispose()
    },
    [dash, eyelet, materials, shapes, studs],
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
    let patchCount = 0
    let artCount = 0
    const offCloth: string[] = []
    const keepArt = new Set<string>()

    const artOf = (pocket: GarmentPocket) => {
      const key = patchArtKey(pocket)
      keepArt.add(key)
      let material = artLooks.current.get(key)

      if (!material) {
        const texture = patchArtTexture({ pocket, onReady: () => setArtReady((n) => n + 1) })
        // Embroidery: matte thread over the patch, its cut-out letters letting the patch show through.
        material = new MeshStandardMaterial({ map: texture, transparent: true, alphaTest: 0.35, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
        artLooks.current.set(key, material)
      }

      return material
    }

    const lookOf = (color: string) => {
      let look = pocketLooks.current.get(color)

      if (!look) {
        look = {
          cloth: new MeshStandardMaterial({ color, roughness: 0.88 }),
          lip: new MeshStandardMaterial({ color, roughness: 0.88, side: DoubleSide }),
          thread: new MeshStandardMaterial({ color: threadColorFor(color), roughness: 0.6 }),
          // A cord's braid is softer than cloth; moulded teeth have a slight sheen.
          cord: new MeshStandardMaterial({ color, roughness: 0.95 }),
          teeth: new MeshStandardMaterial({ color: new Color(color).multiplyScalar(0.85), roughness: 0.45 }),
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

      if (made.art) {
        const art = new Mesh(made.art, artOf(pocket))
        art.name = `${name}-art`
        group.add(art)
        artCount += 1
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
      if (pocket.style === 'patch') patchCount += 1
    }

    // Art no patch wears any more goes.
    for (const [key, material] of artLooks.current) {
      if (!keepArt.has(key)) {
        material.map?.dispose()
        material.dispose()
        artLooks.current.delete(key)
      }
    }

    // Pockets no longer drawn go.
    for (const [key, made] of cache) {
      if (!keep.has(key)) {
        disposePocket(made)
        cache.delete(key)
      }
    }

    const placed: { button: Pick<GarmentButton, 'color'>; matrix: Matrix4 }[] = []
    // Rivets and snaps: metal, by kind and finish.
    const studsPlaced = new Map<string, Matrix4[]>()
    let rivetCount = 0
    let snapCount = 0

    for (const button of trims?.buttons ?? []) {
      const raised = onPocket({ pockets, panel: button.panel, x: button.x, y: button.y, scale: scaleOf })
      const matrix = buttonMatrix({ button, map: surface.map, scale: scaleOf(button.panel), raised })

      if (!matrix) {
        offCloth.push(button.id)
      } else if (button.style) {
        const key = `${button.style}|${button.color}`
        studsPlaced.set(key, [...(studsPlaced.get(key) ?? []), matrix])
        if (button.style === 'rivet') rivetCount += 1
        else snapCount += 1
      } else {
        placed.push({ button, matrix })
      }
    }

    const shown = placed.length + rivetCount + snapCount

    // A cargo pocket's flap button stands on its flap.
    for (const { button, color } of flapButtons) {
      const matrix = buttonMatrix({ button, map: surface.map, scale: scaleOf(button.panel), raised: true, lift: FLAP_BUTTON_LIFT })
      if (matrix) placed.push({ button: { color: color as `#${string}` }, matrix })
    }

    // One set of meshes per button colour, each with its own material, so the GLB carries the colours.
    const byColor = new Map<string, Matrix4[]>()
    placed.forEach(({ button, matrix }) => byColor.set(button.color, [...(byColor.get(button.color) ?? []), matrix]))

    const shaded = [...placed.map(({ matrix }) => matrix), ...[...studsPlaced.values()].flat()]

    if (shaded.length) {
      // Each button's, rivet's and snap's soft shadow on the cloth under it.
      const shadows = new InstancedMesh(shapes.shadow, materials.buttonShadow, shaded.length)
      shaded.forEach((matrix, k) => shadows.setMatrixAt(k, matrix))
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

    for (const [key, matrices] of studsPlaced) {
      const [style, color] = key.split('|') as ['rivet' | 'snap', string]
      let metal = studLooks.current.get(color)

      if (!metal) {
        // Black is a painted finish: less metal, more sheen of its own.
        const black = new Color(color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.15
        metal = new MeshStandardMaterial({ color, roughness: black ? 0.42 : 0.28, metalness: black ? 0.55 : 0.9 })
        studLooks.current.set(color, metal)
      }

      const mesh = new InstancedMesh(studs[style], metal, matrices.length)
      matrices.forEach((matrix, k) => mesh.setMatrixAt(k, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      mesh.castShadow = true
      mesh.name = style === 'rivet' ? 'trim-rivets' : 'trim-snaps'
      group.add(mesh)
    }

    // Drawstrings, zips and belt loops, each rebuilt only when it changes.
    const fittingCache = fittingCacheRef.current
    const keepFittings = new Set<string>()
    const eyelets: Matrix4[] = []
    const teeth = new Map<string, Matrix4[]>()
    const aglets: Matrix4[] = []
    let fittingCount = 0

    for (const fitting of trims?.fittings ?? []) {
      const scale = scaleOf(fitting.panel)
      const key = `${JSON.stringify(fitting)}|${scale.mmX.toFixed(2)}|${scale.mmY.toFixed(2)}`
      keepFittings.add(key)

      if (!fittingCache.has(key)) {
        fittingCache.set(key, buildFitting({ fitting, scale, map: surface.map, hosts: surface.hosts }))
      }

      const made = fittingCache.get(key)

      if (!made) {
        offCloth.push(fitting.id)
        continue
      }

      fittingCount += 1
      const name = `trim-${fitting.id}`
      const own = fitting.color ? lookOf(fitting.color) : null

      if (made.cloth) {
        // A zip's tape or belt loops: in their own colour, or cut from the garment's cloth.
        const host = surface.meshes[made.part]!
        const cloth = new Mesh(made.cloth, own ? own.cloth : firstMaterial(host))
        cloth.name = name
        cloth.castShadow = host.castShadow
        cloth.receiveShadow = host.receiveShadow
        group.add(cloth)
        if (!own) patches.push({ mesh: cloth, host })
      }

      if (made.cord && own) {
        const cord = new Mesh(made.cord, own.cord)
        cord.name = `${name}-cord`
        cord.castShadow = true
        group.add(cord)
      }

      if (made.metal) {
        const metal = new Mesh(made.metal, materials.metal)
        metal.name = `${name}-pull`
        metal.castShadow = true
        group.add(metal)
      }

      if (made.shadow) {
        const shadow = new Mesh(made.shadow, materials.shadow)
        shadow.name = `${name}-shadow`
        shadow.renderOrder = 1
        shadow.userData.notExported = true
        group.add(shadow)
      }

      eyelets.push(...made.eyelets)
      aglets.push(...made.aglets)
      const teethKey = fitting.teeth === 'match' && fitting.color ? fitting.color : 'metal'
      teeth.set(teethKey, [...(teeth.get(teethKey) ?? []), ...made.teeth])
      const stitchKey = fitting.color ?? 'cloth'
      dashes.set(stitchKey, [...(dashes.get(stitchKey) ?? []), ...made.dashes])
      stitchCount += made.dashes.length
    }

    for (const [key, made] of fittingCache) {
      if (!keepFittings.has(key)) {
        disposeFitting(made)
        fittingCache.delete(key)
      }
    }

    const instanced = (geometry: BufferGeometry, material: Material, matrices: Matrix4[], name: string) => {
      if (!matrices.length) return null
      const mesh = new InstancedMesh(geometry, material, matrices.length)
      matrices.forEach((matrix, k) => mesh.setMatrixAt(k, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      mesh.castShadow = true
      mesh.name = name
      group.add(mesh)
      return mesh
    }

    instanced(eyelet.ring, materials.eyelet, eyelets, 'trim-eyelets')
    // Each eyelet's soft shadow on the cloth round it, as a button's.
    const eyeletShadows = instanced(shapes.shadow, materials.buttonShadow, eyelets, 'trim-eyelet-shadows')

    if (eyeletShadows) {
      eyeletShadows.castShadow = false
      eyeletShadows.renderOrder = 1
      eyeletShadows.userData.notExported = true
    }
    instanced(eyelet.hole, materials.eyeletHole, eyelets, 'trim-eyelet-holes')
    instanced(eyelet.aglet, materials.metal, aglets, 'trim-cord-tips')

    for (const [key, matrices] of teeth) {
      instanced(dash, key === 'metal' ? materials.metal : lookOf(key).teeth, matrices, key === 'metal' ? 'trim-zip-teeth' : `trim-zip-teeth-${key.slice(1)}`)
    }

    // Topstitching last: pockets', zips' and belt loops' together, by thread colour.
    for (const [key, matrices] of dashes) {
      if (!matrices.length) continue
      const stitches = new InstancedMesh(dash, key === 'cloth' ? materials.thread : lookOf(key).thread, matrices.length)
      matrices.forEach((matrix, k) => stitches.setMatrixAt(k, matrix))
      stitches.instanceMatrix.needsUpdate = true
      stitches.computeBoundingSphere()
      stitches.name = key === 'cloth' ? 'trim-topstitch' : `trim-topstitch-${key.slice(1)}`
      group.add(stitches)
    }

    let collar: Mesh | null = null

    if (trims?.collar && neckline.ok) {
      collar = new Mesh(collarGeometry({ loop: neckline.loop, axis: neckline.axis, style: trims.collar.style, heightMm: trims.collar.height }), materials.collar)
      collar.name = 'trim-collar'
      collar.castShadow = true
      group.add(collar)
    }

    // Ribbed cuffs and hem band, knitted onto the open edges found for them.
    const bands: Mesh[] = []

    for (const [kind, found] of [['cuffs', cuffEdges], ['hem', hemEdge]] as const) {
      const band = trims?.[kind]

      if (!band || !found?.ok) continue

      found.edges.forEach((edge, k) => {
        const mesh = new Mesh(bandGeometry({ loop: edge.loop, along: edge.along, heightMm: band.height, gather: kind === 'cuffs' ? 0.1 : 0.05 }), materials[kind])
        mesh.name = kind === 'cuffs' ? `trim-cuff-${k + 1}` : 'trim-hem-band'
        mesh.castShadow = true
        group.add(mesh)
        bands.push(mesh)
      })
    }

    // Trims aren't printed on, and the pickers pass through them.
    group.traverse((object) => {
      object.userData.printable = false
      object.raycast = () => {}
    })

    return {
      group,
      patches,
      collar,
      bands: bands.length > 0,
      view: {
        pockets: pocketCount,
        buttons: shown,
        fittings: fittingCount,
        stitches: stitchCount,
        collar: collar !== null,
        patches: patchCount,
        rivets: rivetCount,
        snaps: snapCount,
        patchArt: artCount,
        cuffs: bands.filter((mesh) => mesh.name.startsWith('trim-cuff')).length,
        hem: bands.some((mesh) => mesh.name === 'trim-hem-band'),
        offCloth,
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scaleOf` reads `scales`
  }, [cuffEdges, dash, eyelet, hemEdge, materials, neckline, scales, shapes, studs, surface, trims])

  // A graphic on a patch lands a moment after its patch: draw again then.
  useEffect(() => {
    if (artReady) invalidate()
  }, [artReady, invalidate])

  useLayoutEffect(() => {
    for (const band of [materials.cuffs, materials.hem]) {
      band.normalMap = materials.ribs
      band.normalScale.set(1.2, 1.2)
      band.needsUpdate = true
    }
  }, [materials])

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

    useGarmentTrimView.setState({ src: inkDocument.modelSrc ?? 'house', scales, collarRefusal, cuffsRefusal, hemRefusal, onCloth: surface.map.covers, ...built.view })
  }, [built, collarRefusal, cuffsRefusal, hemRefusal, inkDocument.modelSrc, picking, scales, surface])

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

    if (built.bands) {
      // Each band in its own colour, or the garment's as it eases in.
      materials.cuffs.color.copy(trims?.cuffs?.color ? new Color(trims.cuffs.color) : cloth)
      materials.hem.color.copy(trims?.hem?.color ? new Color(trims.hem.color) : cloth)
    }

    const threadColor = threadColorFor(cloth)

    if (!materials.thread.color.equals(threadColor)) {
      materials.thread.color.copy(threadColor)
    }
  })

  const onCloth = useMemo(() => surface.map.covers, [surface])
  return picking ? (
    <>
      <PlaceOnGarment scales={scales} panelUv={inkDocument.panelUv} onCloth={onCloth} />
      <PickOnGarment root={root} map={surface.map} trims={trims} scales={scales} />
    </>
  ) : null
}

/** How far past side-on (cosine) the cloth under a trim may turn and the trim still be picked (as a corner handle). */
const PICK_FACING_SLACK = 0.2
/** How much nearer other cloth may be than a trim's middle before it hides it (metres, as a corner handle). */
const PICK_OCCLUSION_SLACK = 0.03

/**
 * With Pockets & buttons open, a press on a pocket, label, button or
 * fitting on the 3D garment picks it, and a drag moves it across the
 * garment's surface (client review, 19 Dec: "they can be resized but not
 * moved", the graphic underneath was grabbed instead). The press is taken
 * before the canvas hears it, so the orbit, a print beneath and the cloth
 * never do; print layers are not pickable in this tool anyway
 * (`surfaceGesture`). The trim follows the cloth under the pointer on its
 * own panel, keeping where it was held, and pulls to the chest, hip and
 * placket anchors (`snapTrim`; Alt places freely), with the anchor's line
 * drawn while it holds. A pocket with a mirrored twin moves with it
 * (`moveWithTwin`). It shows live and lands as one undo step on release.
 *
 * A press on bare cloth still turns the garment, a pinch still zooms, and
 * a tap there lets go of the picked trim. A second finger landing mid-drag
 * puts the trim back and leaves the fingers to the pinch. A small trim
 * answers to a finger's width round it (`pickTrimOnScreen`). With any
 * other tool a press on a trim does nothing.
 */
function PickOnGarment({ root, map, trims, scales }: { root: Object3D; map: SurfaceMap; trims: Trims | undefined; scales: Record<string, PanelScale> }) {
  const gl = useThree((state) => state.gl)
  const getThree = useThree((state) => state.get)
  const on = useEditorStore((state) => state.mode === 'design' && state.createStep === 'design' && state.designTool === 'trims')
  const placing = useTrimPlacing((state) => state.kind !== null)
  const latest = useRef({ map, trims, scales })
  latest.current = { map, trims, scales }

  useEffect(() => {
    if (!on || placing) {
      return
    }

    const element = gl.domElement
    const raycaster = new Raycaster()
    const world = new Vector3()
    const normal = new Vector3()
    const toCamera = new Vector3()
    // Every finger down: a second one makes it a pinch, not a tap.
    const fingers = new Set<number>()
    let down: { id: number; x: number; y: number; at: number } | null = null
    // A trim held: where it was, where the cloth under the press was, and its last move.
    let held: {
      pointerId: number
      entry: PlacedTrim
      trims: Trims | undefined
      grab: { x: number; y: number }
      from: { x: number; y: number }
      moved: boolean
      last: TrimEdit | null
      anchor: string | null
    } | null = null
    const pointAt = () => {
      const { camera, scene } = getThree()
      return createPanelPointAt({ element, camera, scene, panelUv: () => useEditorStore.getState().document.panelUv })
    }

    // Each trim's box on screen, where its middle can be seen.
    const onScreen = (): TrimOnScreen[] => {
      const { camera, size, scene } = getThree()
      const { map: surface, trims: current, scales: measured } = latest.current
      root.updateWorldMatrix(true, false)
      const project = (point: readonly number[]) => {
        const ndc = world.set(point[0]!, point[1]!, point[2]!).applyMatrix4(root.matrixWorld).project(camera)
        return ndc.z > 1 || ndc.z < -1 ? null : { x: ((ndc.x + 1) / 2) * size.width, y: ((1 - ndc.y) / 2) * size.height }
      }
      const out: TrimOnScreen[] = []

      for (const entry of placedTrims(current)) {
        const scale = measured[entry.panel] ?? fallbackPanelScale({ aspect: 6 / 7 })
        const middle = surface.locate(entry.panel, entry.x, entry.y)

        if (!middle) {
          continue
        }

        world.set(...middle.point).applyMatrix4(root.matrixWorld)
        normal.set(...middle.normal).transformDirection(root.matrixWorld)
        const depth = toCamera.copy(camera.position).sub(world).length()

        // Round the back, or behind an arm or the other sleeve: not this press's.
        if (normal.dot(toCamera.normalize()) < -PICK_FACING_SLACK) {
          continue
        }

        raycaster.set(camera.position, world.clone().sub(camera.position).normalize())
        raycaster.far = depth
        const hit = raycaster.intersectObjects(scene.children, true).find((each) => (each.object as Mesh).isMesh && each.object.visible && !each.object.userData.stageCatcher)

        if (hit && hit.distance < depth - PICK_OCCLUSION_SLACK) {
          continue
        }

        const centre = project(middle.point)
        const quad = trimCornerPoints({ entry, scale }).map((corner) => {
          const reach = reachOnSurface({ map: surface, panel: entry.panel, from: { x: entry.x, y: entry.y }, to: corner })
          const edge = reach && Number.isFinite(reach.past) ? project(reach.point) : null
          // A corner past the cloth is carried on from its edge on screen, as a corner handle is.
          return edge && centre && reach!.past > 1 ? { x: centre.x + (edge.x - centre.x) * reach!.past, y: centre.y + (edge.y - centre.y) * reach!.past } : edge
        })

        if (quad.every((corner) => corner !== null)) {
          out.push({ id: entry.id, quad, depth })
        } else if (centre) {
          out.push({ id: entry.id, quad: [centre, centre, centre, centre], depth })
        }
      }

      return out
    }

    const letGo = ({ commit }: { commit: boolean }) => {
      const drag = held
      held = null
      useTrimPreview.setState({ trims: null })
      clearSurfaceGuides()

      if (!drag || !drag.moved || !drag.last || !commit) {
        return
      }

      const store = useEditorStore.getState()
      const result = store.editGarmentTrims({ edit: drag.last })
      const name = trimName({ trims: store.document.trims, id: drag.entry.id })
      announce({ message: result.ok ? `${name} moved${drag.anchor ? ` to ${drag.anchor.toLowerCase()}` : ''}.` : result.reason })
    }

    // Seen first (window, capture), so a press on a trim never reaches the canvas: no orbit, no print grabbed.
    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !element.contains(event.target)) {
        return
      }

      fingers.add(event.pointerId)

      // A second finger: the trim goes back, and the fingers are the pinch's.
      if (held && held.pointerId !== event.pointerId) {
        letGo({ commit: false })
        down = null
        return
      }

      down = fingers.size === 1 && event.button <= 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp } : null

      if (!down) {
        return
      }

      const rect = element.getBoundingClientRect()
      const id = pickTrimOnScreen({ tap: { x: event.clientX - rect.left, y: event.clientY - rect.top }, trims: onScreen(), touch: event.pointerType === 'touch' })

      if (!id) {
        return
      }

      const store = useEditorStore.getState()
      const entry = placedTrims(store.document.trims).find((each) => each.id === id)
      const under = pointAt()(event.clientX, event.clientY)

      if (!entry) {
        return
      }

      event.stopPropagation()
      event.preventDefault()

      if (store.selectedTrimId !== id) {
        store.selectTrim({ trimId: id })
        announce({ message: `${trimName({ trims: store.document.trims, id })} selected.` })
      }

      // Pressed just off the cloth (a finger's reach round a small trim): it is held by its middle.
      const grab = under && under.panel === entry.panel ? { x: under.x - entry.x, y: under.y - entry.y } : { x: 0, y: 0 }
      held = { pointerId: event.pointerId, entry, trims: store.document.trims, grab, from: { x: event.clientX, y: event.clientY }, moved: false, last: null, anchor: null }
    }

    const onMove = (event: PointerEvent) => {
      const drag = held

      if (!drag || drag.pointerId !== event.pointerId) {
        return
      }

      event.stopPropagation()
      event.preventDefault()

      if (!drag.moved && Math.hypot(event.clientX - drag.from.x, event.clientY - drag.from.y) <= TAP_SLOP_PX) {
        return
      }

      drag.moved = true
      const under = pointAt()(event.clientX, event.clientY)

      // Off the cloth, or over another panel: it waits at its last place.
      if (!under || under.panel !== drag.entry.panel) {
        return
      }

      const { scales: measured } = latest.current
      const scale = measured[drag.entry.panel] ?? fallbackPanelScale({ aspect: 6 / 7 })
      const loose = { x: under.x - drag.grab.x, y: under.y - drag.grab.y }
      const anchors = trimAnchors({ panel: drag.entry.panel, entry: drag.entry })
      const snapped = event.altKey ? { ...loose, anchors: [] } : snapTrim({ ...loose, anchors, scale })
      const edit = moveWithTwin({ trims: drag.trims, entry: drag.entry, x: snapped.x, y: snapped.y, scale })
      const result = editTrims({ trims: drag.trims, edit })

      if (!result.ok) {
        return
      }

      drag.last = edit
      drag.anchor = snapped.anchors[0]?.name ?? null
      useTrimPreview.setState({ trims: result.trims ?? null })
      showSurfaceGuides({
        panel: drag.entry.panel,
        xs: snapped.anchors.flatMap((anchor) => (anchor.x !== undefined ? [anchor.x] : [])),
        ys: snapped.anchors.flatMap((anchor) => (anchor.y !== undefined ? [anchor.y] : [])),
      })
      invalidate()
    }

    const onUp = (event: PointerEvent) => {
      const start = down
      fingers.delete(event.pointerId)
      down = null

      if (held && held.pointerId === event.pointerId) {
        event.stopPropagation()
        letGo({ commit: event.type === 'pointerup' })
        return
      }

      if (event.type !== 'pointerup' || !start || start.id !== event.pointerId || !isTap({ from: start, to: { x: event.clientX, y: event.clientY }, ms: event.timeStamp - start.at })) {
        return
      }

      if (!(event.target instanceof Node) || !element.contains(event.target)) {
        return
      }

      const store = useEditorStore.getState()

      // Bare cloth, or off the garment: let go, as on the flat side.
      if (store.selectedTrimId) {
        store.selectTrim({ trimId: null })
      }
    }

    const invalidate = () => getThree().invalidate()
    window.addEventListener('pointerdown', onDown, { capture: true })
    window.addEventListener('pointermove', onMove, { capture: true })
    window.addEventListener('pointerup', onUp, { capture: true })
    window.addEventListener('pointercancel', onUp, { capture: true })

    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true })
      window.removeEventListener('pointermove', onMove, { capture: true })
      window.removeEventListener('pointerup', onUp, { capture: true })
      window.removeEventListener('pointercancel', onUp, { capture: true })

      if (held) {
        letGo({ commit: false })
      }
    }
  }, [getThree, gl, on, placing, root])

  return null
}

/**
 * A pocket or button waiting to be placed goes where the garment is
 * clicked or tapped (a press that didn't turn it): the same panel point a
 * print dropped there would take.
 */
function PlaceOnGarment({ scales, panelUv, onCloth }: { scales: Record<string, PanelScale>; panelUv: DesignDocument['panelUv']; onCloth: (panel: string, x: number, y: number) => boolean }) {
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
        edit: placeTrim({ kind, id, panel: point.panel, at: { x: point.x, y: point.y }, scale, preset, onCloth: (panel, x, y) => onCloth(panel, x, y) }),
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
  }, [camera, gl, kind, onCloth, panelUv, scales, scene])

  return null
}
