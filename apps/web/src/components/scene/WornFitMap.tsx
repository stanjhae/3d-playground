import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { BufferAttribute, Color, DoubleSide, type Group, Matrix4, Mesh, MeshLambertMaterial, SRGBColorSpace, Vector3 } from 'three'

import { avatarBodyMesh } from '../../lib/avatar-body-mesh'
import type { ArmPose, AvatarMeasurements, LegPose } from '../../lib/avatar-geometry'
import { avatarModelPath } from '../../lib/avatars'
import { addSkin, isSkin, removeSkin, type Skin } from '../../lib/cloth-skin'
import { skinDistance } from '../../lib/cloth/body-field'
import { usePatternDrape } from '../../lib/pattern-drape-status'
import { onArm, roomLacking } from '../../lib/true-size'
import { measureWornFit, type WornFit, wornFitColor, type WornPart } from '../../lib/worn-fit'
import { useWornFit } from '../../lib/worn-fit-store'

/** Cloth still for this long is measured, milliseconds. */
const SETTLE_MS = 300
/** How often it asks for a measurement before giving up: a garment with no cloth to read. */
const MAX_ASKS = 100
/** The garment's cloth, as the models and drapes name it: not its buttons, zips or trims. */
const CLOTH = /^(body|skirt|collar|lining)/

/**
 * Measures how the garment on the figure fits, from the cloth and skin on
 * the stage (`measureWornFit`), for the panel's words (`useWornFit`); and,
 * with `show`, colours the cloth by it: tight, comfortable, loose. The same
 * for a ready model and a Pattern design's own drape. Loaded with the
 * first figure put on (AvatarBody).
 */
export default function WornFitMap({
  garment,
  measurements,
  armPose,
  legPose,
  sleeved,
  show,
}: {
  /** The group holding the worn garment's meshes. */
  garment: RefObject<Group | null>
  measurements: AvatarMeasurements
  armPose: ArmPose
  legPose: LegPose
  /** Whether the garment has sleeves: cloth by the arms is read as one only then. */
  sleeved: boolean
  show: boolean
}) {
  const { scene } = useGLTF(avatarModelPath({ build: measurements.build }))
  const invalidate = useThree((state) => state.invalidate)
  const draping = usePatternDrape((state) => state.state === 'draping')
  // Built when first measured, once per figure and pose.
  const body = useMemo(() => {
    let read: { distance: ReturnType<typeof skinDistance>; scale: readonly [number, number] } | null | undefined
    return () => {
      if (read === undefined) {
        const mesh = avatarBodyMesh({ scene, measurements, armPose, legPose })
        read = mesh ? { distance: skinDistance(mesh), scale: mesh.scale } : null
      }

      return read
    }
  }, [armPose, legPose, measurements, scene])

  const state = useRef<{ cloth: string; since: number; fit: { cloth: string; body: unknown; meshes: Mesh[]; ease: WornFit['ease'] } | null; skins: Skin[] }>({
    cloth: '',
    since: 0,
    fit: null,
    skins: [],
  })
  const material = useMemo(
    () =>
      new MeshLambertMaterial({
        vertexColors: true,
        // The stage's lights add up to more than one: cloth facing them comes out the key's colour.
        color: new Color().setScalar(0.62),
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        // Colours read as the key's, not tone-mapped.
        toneMapped: false,
      }),
    [],
  )

  const clear = () => {
    state.current.skins.forEach(removeSkin)
    state.current.skins = []
  }

  useEffect(() => () => material.dispose(), [material])
  useEffect(
    () => () => {
      clear()
      useWornFit.setState({ zones: null })
    },
    [],
  )
  // On demand, nothing draws unless asked: these are what change the map.
  useEffect(() => invalidate(), [body, draping, invalidate, show])

  // Cloth can land without a redraw of its own (a phone, right after the page loads): ask again until it is measured, then stop, so an idle studio draws nothing.
  const asks = useRef(0)
  useEffect(() => {
    asks.current = 0
    const timer = window.setInterval(() => {
      if (useWornFit.getState().zones || asks.current >= MAX_ASKS) return
      asks.current += 1
      invalidate()
    }, SETTLE_MS + 20)
    return () => window.clearInterval(timer)
  }, [body, draping, invalidate])

  useFrame(() => {
    const root = garment.current
    const now = state.current

    if (!root?.parent) {
      return
    }

    const meshes: Mesh[] = []
    root.traverse((object) => {
      if (object instanceof Mesh && !isSkin(object) && CLOTH.test(object.name) && object.geometry.getAttribute('position')) meshes.push(object)
    })
    const cloth = meshes.map((mesh) => mesh.geometry.uuid).join()

    if (cloth !== now.cloth) {
      now.cloth = cloth
      now.since = performance.now()
      clear()
      useWornFit.setState({ zones: null })
      asks.current = 0
    }

    const stale = now.fit?.cloth !== cloth || now.fit.body !== body

    if (stale) {
      if (draping || meshes.length === 0 || performance.now() - now.since < SETTLE_MS) {
        return
      }

      const skin = body()

      if (!skin) {
        return
      }

      clear()
      const [across, up] = skin.scale
      // The figure's own room: the body's metres, floor at 0.
      root.parent.updateWorldMatrix(true, true)
      const toRoom = new Matrix4().copy(root.parent.matrixWorld).invert()
      const place = new Matrix4()
      const point = new Vector3()
      const parts: WornPart[] = meshes.map((mesh) => {
        const position = mesh.geometry.getAttribute('position')
        const positions = new Float32Array(position.count * 3)
        const sleeve = new Uint8Array(position.count)
        place.multiplyMatrices(toRoom, mesh.matrixWorld)

        for (let v = 0; v < position.count; v += 1) {
          point.fromBufferAttribute(position, v).applyMatrix4(place).toArray(positions, v * 3)
          sleeve[v] = sleeved && onArm({ x: point.x / across, y: point.y / up, z: point.z / across, armPose }) ? 1 : 0
        }

        const lacking = position instanceof BufferAttribute ? roomLacking(position.array) : null
        return { positions, sleeve, short: lacking ? Float32Array.from(lacking, (value) => value * across) : null }
      })
      const fit = measureWornFit({ parts, distance: skin.distance, up })
      now.fit = { cloth, body, meshes, ease: fit.ease }
      useWornFit.setState({ zones: fit.zones })
    }

    if (!show) {
      if (now.skins.length) {
        clear()
        invalidate()
      }

      return
    }

    if (now.skins.length === 0 && now.fit) {
      const color = new Color()
      now.skins = now.fit.meshes.map((source, index) => {
        const ease = now.fit!.ease[index]!
        const colors = new Float32Array(ease.length * 3)

        ease.forEach((value, v) => {
          const [r, g, b] = wornFitColor({ ease: value })
          // The key is sRGB; vertex colours are linear.
          color.setRGB(r, g, b, SRGBColorSpace).toArray(colors, v * 3)
        })

        return addSkin({ source, material, name: 'fit-map', color: colors })
      })
      invalidate()
    }
  })

  return null
}
