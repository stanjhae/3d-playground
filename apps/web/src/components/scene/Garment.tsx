import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import {
  BufferAttribute,
  CanvasTexture,
  Color,
  type Material,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
  type Object3D,
  type Texture,
} from 'three'

import { bindInkMap, tintUnprinted } from '../../lib/apply-ink'
import { useBlendPoints, withDraggedPoint } from '../../lib/blend-points'
import {
  applyLiveOverrides,
  captureMeshMaterials,
  cloneObjectMaterials,
  listMeshes,
  neutraliseBakedCloth,
  stampAncestorNames,
  stampFabricUvScale,
} from '../../lib/apply-overrides'
import {
  createEmptyDocument,
  documentFromDesign,
  documentHasInk,
  type DesignDocument,
  type PanelId,
} from '../../lib/design-document'
import { CONCEPT_FEATURES } from '../../lib/concept-flags'
import type { GarmentId, MaterialOverride } from '../../lib/design-schema'
import { ACTIVE_OUTLINE_COLOR } from '../../lib/outline-view'
import { OUTLINE_MIN_LENGTH_WIDTHS, activeOutlineWidth, panelOutline, shapesFromScene, usePanelShapes } from '../../lib/panel-shape'
import { useLoadSideShapes, useSideShape } from '../../lib/side-shapes'
import { atlasSourceRect } from '../../lib/panel-uv'
import { resolveGarmentId } from '../../lib/design-schema'
import { getCanonicalDocument, liveStrokeLayerId, useEditorStore } from '../../lib/editor-store'
import { garmentSrc } from '../../lib/garment-parts'
import { applyLayerEdit } from '../../lib/layer-hit'
import { useLayerImageLoad } from '../../lib/layer-images'
import { ATLAS_COMPILER_VERSION, artworkState, useAtlasBuild } from '../../lib/atlas-status'
import { baseColorSampler, createLiveAtlas } from '../../lib/paint-atlas'
import { activeOutlineOpacity, ACTIVE_OUTLINE_HOLD_MS, usePanelPointer, watchPanelPointer } from '../../lib/selection-chrome'
import { hasTrims } from '../../lib/trims/garment-trims'
import { textFacesVersion, useTextFacesVersion } from '../../lib/text-faces'
import { detailNormalMapAt, resolveDetail } from '../../lib/fabric-detail'
import { useFabricTextures } from '../../lib/fabric-textures'
import { removeSheerDepth, syncSheerDepth } from '../../lib/sheer-depth'
import { readGarmentMaterial, useGarmentMaterialProbe } from '../../lib/garment-material-probe'
import { createClothingMesh } from '../../lib/tee-geometry'
import { createShapeRig, garmentSpacePositions, shapeMapFor } from '../../lib/garment-shape'
import { fitGarment } from '../../lib/garment-fit'
import { applyFollowedNormals } from '../../lib/deformed-normals'
import { disposeObjectTree } from '../../lib/dispose-object'
import { clearStudioGarment, setStudioGarment } from '../../lib/export/studio-garment'
import { ClothingPoseContext, GarmentFitContext } from './clothing-pose'
import { SelectableMesh } from './SelectableMesh'

// A failed download reaches the canvas's boundary, whose Retry loads it again.
const PatternGarment = retryableLazy(() => import('./PatternGarment'))
// Trims anywhere: their own chunk, fetched for a design with trims or while the Trims tool is open.
// Only in a build with `VITE_FLP_TRIMS` (the literal env read, so the chunk is left out otherwise).
const GarmentTrims = import.meta.env.VITE_FLP_TRIMS === 'true' ? retryableLazy(() => import('./GarmentTrims')) : null
// Corner handles on the 3D garment: their own chunk, fetched once something is selected to resize.
const StudioResizeHandles = retryableLazy(() => import('./StudioResizeHandles'))
const BlendPointHandles = retryableLazy(() => import('./StudioResizeHandles').then((module) => ({ default: module.BlendPointHandles })))

const DRACO_DECODER_PATH = '/draco/'
const DEFAULT_GARMENT_SRC = garmentSrc({ garmentId: 'gown' })

useGLTF.setDecoderPath(DRACO_DECODER_PATH)

// The alpha's only garment is the tee, so the gown's 900 KB waits until asked for.
if (CONCEPT_FEATURES) {
  useGLTF.preload(DEFAULT_GARMENT_SRC)
}

type DetachedNode = {
  object: Object3D
  children: DetachedNode[]
}

function detachChildren({ object }: { object: Object3D }): DetachedNode {
  const children = [...object.children]

  for (const child of children) {
    object.remove(child)
  }

  return {
    object,
    children: children.map((child) => detachChildren({ object: child })),
  }
}

function GarmentNode({
  node,
  picking,
}: {
  node: DetachedNode
  picking: boolean
}) {
  if (node.object instanceof Mesh) {
    return (
      <SelectableMesh
        name={node.object.name}
        mesh={node.object}
        picking={picking}
      >
        {node.children.map((child) => (
          <GarmentNode
            key={child.object.uuid}
            node={child}
            picking={picking}
          />
        ))}
      </SelectableMesh>
    )
  }

  return (
    <primitive object={node.object}>
      {node.children.map((child) => (
        <GarmentNode key={child.object.uuid} node={child} picking={picking} />
      ))}
    </primitive>
  )
}

function lerpMaterials({
  meshes,
  amount,
}: {
  meshes: Mesh[]
  amount: number
}) {
  for (const mesh of meshes) {
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]

    for (const material of materials) {
      if (
        !(material instanceof MeshStandardMaterial) &&
        !(material instanceof MeshPhysicalMaterial)
      ) {
        continue
      }

      const target = material.userData.targetColor as Color | undefined

      if (target) {
        material.color.lerp(target, amount)
      }

      if (typeof material.userData.targetRoughness === 'number') {
        material.roughness +=
          (material.userData.targetRoughness - material.roughness) * amount
      }
    }
  }
}

function useInkDocument({
  garmentId,
  overrides,
  picking,
  artMap,
  structural,
  document: documentProp,
}: {
  garmentId?: GarmentId | null
  overrides: MaterialOverride[]
  picking: boolean
  artMap?: string
  structural?: DesignDocument['structural']
  document?: DesignDocument
}) {
  const storeDocument = useEditorStore((state) => state.document)
  // A colour point mid-drag shows where it is now (colour blend areas).
  const blendDragging = useBlendPoints((state) => state.dragging)

  return useMemo(() => {
    if (documentProp) {
      return documentProp
    }

    if (artMap || structural) {
      return documentFromDesign({
        design: {
          garmentId: garmentId ?? undefined,
          overrides,
          artMap,
          structural,
        },
      })
    }

    return picking
      ? blendDragging
        ? withDraggedPoint({ document: storeDocument, canonical: getCanonicalDocument(), dragging: blendDragging })
        : storeDocument
      : createEmptyDocument({ garmentId })
  }, [
    artMap,
    blendDragging,
    documentProp,
    garmentId,
    overrides,
    picking,
    storeDocument,
    structural,
  ])
}

export function Garment({
  src,
  garmentId,
  overrides: overridesProp,
  picking = true,
  artMap,
  structural,
  document: documentProp,
}: {
  src?: string
  garmentId?: GarmentId | null
  overrides?: MaterialOverride[]
  picking?: boolean
  artMap?: string
  structural?: DesignDocument['structural']
  document?: DesignDocument
}) {
  const storeOverrides = useEditorStore((state) => state.overrides)
  const overrides = overridesProp ?? storeOverrides
  const inkDocument = useInkDocument({
    garmentId,
    overrides,
    picking,
    artMap,
    structural,
    document: documentProp,
  })
  const resolvedId = resolveGarmentId({ garmentId })
  const modelSrc =
    inkDocument.modelSrc ??
    src ??
    garmentSrc({
      garmentId,
      structural: inkDocument.structural,
    })

  // Pattern mode: the pieces are draped in the cloth worker (its own chunk).
  // The template's model stands in until the first drape lands.
  if (inkDocument.pattern && inkDocument.panelUv) {
    const model = <GltfGarment src={modelSrc} inkDocument={inkDocument} overrides={overrides} picking={picking} />

    return (
      <Suspense fallback={model}>
        <PatternGarment
          inkDocument={inkDocument as DesignDocument & { pattern: NonNullable<DesignDocument['pattern']> }}
          overrides={overrides}
          picking={picking}
          fallback={model}
        />
      </Suspense>
    )
  }

  // Tee documents on @1–@3 are built by code; @4 and other templates load their model.
  if (resolvedId === 'tee' && !inkDocument.modelSrc) {
    return (
      <HouseFormGarment
        inkDocument={inkDocument}
        overrides={overrides}
        picking={picking}
      />
    )
  }

  return (
    <GltfGarment
      src={modelSrc}
      inkDocument={inkDocument}
      overrides={overrides}
      picking={picking}
    />
  )
}

function HouseFormGarment({
  inkDocument,
  overrides,
  picking,
}: {
  inkDocument: DesignDocument
  overrides: MaterialOverride[]
  picking: boolean
}) {
  const pose = useContext(ClothingPoseContext)
  const scene = useMemo(() => {
    return createClothingMesh({
      neck: inkDocument.structural.neck ?? 'crew',
      hem: inkDocument.structural.hem ?? 'long',
      sleeve: inkDocument.structural.sleeve ?? 'short',
      pose,
    })
  }, [
    inkDocument.structural.hem,
    inkDocument.structural.neck,
    inkDocument.structural.sleeve,
    pose,
  ])

  // A neck, hem or sleeve change builds a new tee: free the last one.
  useEffect(() => () => disposeObjectTree({ root: scene }), [scene])

  return (
    <SeatedForm
      scene={scene}
      inkDocument={inkDocument}
      overrides={overrides}
      picking={picking}
      clothDetail
    />
  )
}

function GltfGarment({
  src,
  inkDocument,
  overrides,
  picking,
}: {
  src: string
  inkDocument: DesignDocument
  overrides: MaterialOverride[]
  picking: boolean
}) {
  const { scene } = useGLTF(src)
  const panelUv = inkDocument.panelUv

  // The flat sides shade what falls off the garment: each panel's printable
  // shape, read once per model from its print UVs.
  useEffect(() => {
    if (!picking || !panelUv) {
      return
    }

    const shapes = shapesFromScene({ scene, panelUv })
    usePanelShapes.getState().setShapes({ src, shapes, source: 'traced' })
  }, [panelUv, picking, scene, src])

  return (
    <SeatedForm
      scene={scene}
      inkDocument={inkDocument}
      overrides={overrides}
      picking={picking}
    />
  )
}

/**
 * Each cloth material's own relief (a model's normal map, or none), kept
 * the first time the Surface choice is applied, so "Fabric's own" puts it
 * back. A WeakMap, as a material's `userData` is copied through JSON.
 */
const ownNormalMaps = new WeakMap<Material, Texture | null>()

/** Atlases this large draw a half-size draft while a mark is dragged (5 Dec). */
const DRAFT_MIN_ATLAS = 1024

type Ring = { image: CanvasImageSource; x: number; y: number; width: number; height: number; opacity: number }
type PaintedFrame = { pixels: Uint8ClampedArray; flashKey: unknown[]; ring: Ring | null }
type Rect = { x0: number; y0: number; x1: number; y1: number }

function ringRect(ring: Ring | null): Rect | null {
  return ring ? { x0: Math.floor(ring.x), y0: Math.floor(ring.y), x1: Math.ceil(ring.x + ring.width), y1: Math.ceil(ring.y + ring.height) } : null
}

function sameRing(a: Ring | null, b: Ring | null) {
  return a === b || (a !== null && b !== null && a.image === b.image && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.opacity === b.opacity)
}

/**
 * What to repaint over the frame the canvas holds: the pixels that changed
 * (`dirty`, null when unknown, so all), and the outline's rectangle before
 * and after when it changed. Null means everything.
 */
function repaintRegion({ dirty, before, after }: { dirty: Rect | null; before: Ring | null; after: Ring | null }): Rect | null {
  if (!dirty) {
    return null
  }

  if (sameRing(before, after)) {
    return dirty
  }

  return [ringRect(before), ringRect(after)].reduce<Rect>(
    (union, rect) =>
      !rect
        ? union
        : union.x1 <= union.x0 || union.y1 <= union.y0
          ? rect
          : { x0: Math.min(union.x0, rect.x0), y0: Math.min(union.y0, rect.y0), x1: Math.max(union.x1, rect.x1), y1: Math.max(union.y1, rect.y1) },
    dirty,
  )
}

/**
 * How strongly the side being edited is outlined now (`activeOutlineOpacity`):
 * a moment after `panel` changes, fading out as the pointer leaves its 2D
 * panel, and while the pointer is over it.
 */
function useActiveOutlineOpacity({
  panel,
  designing,
  capturingAngles,
  pointerOverPanel,
}: {
  panel: string
  designing: boolean
  capturingAngles: boolean
  pointerOverPanel: boolean
}) {
  const [clock, setClock] = useState({ switchedAt: -Infinity, now: 0 })
  const seen = useRef({ panel, pointerOverPanel })

  useLayoutEffect(() => {
    const before = seen.current
    seen.current = { panel, pointerOverPanel }
    const now = performance.now()

    if (before.panel !== panel) {
      setClock({ switchedAt: now, now })
    } else if (before.pointerOverPanel && !pointerOverPanel) {
      // Leaving the panel fades the outline out from where it was.
      setClock({ switchedAt: now - ACTIVE_OUTLINE_HOLD_MS, now })
    }
  }, [panel, pointerOverPanel])

  const { opacity, nextChangeMs } = activeOutlineOpacity({
    designing,
    capturingAngles,
    pointerOverPanel,
    sinceSwitchMs: clock.now - clock.switchedAt,
  })

  useEffect(() => {
    if (nextChangeMs === null) {
      return
    }

    const timer = setTimeout(() => setClock((current) => ({ ...current, now: performance.now() })), nextChangeMs)
    return () => clearTimeout(timer)
  }, [clock, nextChangeMs])

  return opacity
}

/**
 * The side to outline on the garment: the one last pointed at in the flat
 * view, until another is picked to work on. It stays after the pointer
 * leaves, so the line fades where it was rather than jumping back.
 */
function useLitPanel({ paintPanel, pointedPanel }: { paintPanel: PanelId; pointedPanel: PanelId | null }) {
  const [lit, setLit] = useState({ panel: paintPanel, paintPanel })
  const panel = pointedPanel ?? (lit.paintPanel === paintPanel ? lit.panel : paintPanel)

  // Adjusted while rendering, as React advises for state that follows props.
  if (panel !== lit.panel || paintPanel !== lit.paintPanel) {
    setLit({ panel, paintPanel })
  }

  return panel
}

export function SeatedForm({
  scene,
  inkDocument,
  overrides,
  picking,
  clothDetail = false,
}: {
  scene: Object3D
  inkDocument: DesignDocument
  overrides: MaterialOverride[]
  picking: boolean
  clothDetail?: boolean
}) {
  const activeStroke = useEditorStore((state) => state.activeStroke)
  const activeLayerEdit = useEditorStore((state) => state.activeLayerEdit)
  const panelFlash = useEditorStore((state) => state.panelFlash)
  // The side being drawn on is outlined on the garment too (tester, 22 Nov),
  // but only to say which side it is: for a moment after it is picked and
  // while the pointer is over its 2D panel (collaborator, 5 Dec: red lines
  // on a white dress). Only while designing, never in captured stills.
  const paintPanel = useEditorStore((state) => state.paintPanel)
  const designing = useEditorStore((state) => picking && state.createStep === 'design')
  const capturingAngles = useEditorStore((state) => state.capturingAngles)
  const pointerPanel = usePanelPointer((state) => state.panel)
  // Another side under the pointer, or its thumbnail, is outlined instead, so
  // it shows which part of the garment it is; never mid-stroke or mid-drag.
  const pointedPanel = !activeStroke && !activeLayerEdit && pointerPanel && inkDocument.panelUv?.[pointerPanel] ? pointerPanel : null
  const litPanel = useLitPanel({ paintPanel, pointedPanel })
  const outlineOpacity = useActiveOutlineOpacity({
    panel: litPanel,
    designing,
    capturingAngles,
    pointerOverPanel: pointerPanel === litPanel,
  })
  const outlinedPanel = outlineOpacity > 0 ? litPanel : null

  useEffect(() => (picking ? watchPanelPointer() : undefined), [picking])
  useLoadSideShapes({ document: inkDocument, when: picking })
  const { triangles: outlineTriangles, key: outlineKey } = useSideShape({ document: inkDocument, panel: litPanel })
  // Only the fabrics this garment wears; a newly picked one shows once its maps land.
  const loadedMaps = useFabricTextures({ mapIds: overrides.map((override) => override.mapId), custom: overrides.map((override) => override.custom) })
  // The studio's Surface choice; anywhere else, each fabric's own relief.
  const storeSurface = useEditorStore((state) => state.surface)
  const surface = picking ? storeSurface : 'preset'
  const lerpClock = useRef(1)
  // On-demand rendering: each change below asks for a frame.
  const invalidate = useThree((state) => state.invalidate)
  const stage = useThree((state) => state.scene)
  // Eight taps are plenty for cloth at the studio's angles, and cheap everywhere.
  const maxAnisotropy = useThree((state) => Math.min(8, state.gl.capabilities?.getMaxAnisotropy?.() ?? 1))
  const atlasRef = useRef<CanvasTexture | null>(null)
  // A drag draws into a half-size draft instead (5 Dec), so the full atlas
  // keeps the design as it was and catches up once on release.
  const draftRef = useRef<CanvasTexture | null>(null)
  // A drag's next paint, drawn once in the frame that shows it: pointer
  // moves faster than frames never paint twice per frame.
  const pendingPaint = useRef<(() => void) | null>(null)
  const { images: layerImages, settled: imagesSettled } = useLayerImageLoad({ document: inkDocument })
  const textFaces = useTextFacesVersion()
  // Its own cache: the tee leaves pending words out.
  const [liveAtlas] = useState(() => createLiveAtlas())
  const [draftAtlas] = useState(() => createLiveAtlas())
  // What each print canvas last showed: the live frame's pixels and the tint and outline drawn over them.
  const lastPaint = useRef(new WeakMap<CanvasTexture, PaintedFrame>())
  // What the cloth was last given to print, so a drag's frames don't rebind it.
  const boundInk = useRef<{ texture: CanvasTexture | null; meshes: Mesh[]; printUv: boolean } | null>(null)

  // The model's shape map (`garment-shape-maps.ts`), by its garment and version.
  const shapeMap = shapeMapFor({ garmentId: inkDocument.garmentId, garmentVersion: inkDocument.garmentVersion })

  const { tree, meshes, baseMaterials, shapeRig, toGarment } = useMemo(() => {
    const root = scene.clone(true)
    cloneObjectMaterials({ root })
    // The cloth is the garment colour, not a downloaded model's baked look.
    neutraliseBakedCloth({ root })
    stampAncestorNames({ root })
    const baseMaterials = captureMeshMaterials({ root })
    const meshes = listMeshes({ root })
    // Each mesh into the model's own frame (the body's, on a figure), for the try-on fit.
    root.updateMatrixWorld(true)
    const fromRoot = new Matrix4().copy(root.matrixWorld).invert()
    const toGarment = meshes.map((mesh) => new Matrix4().multiplyMatrices(fromRoot, mesh.matrixWorld))
    // Each piece's fabric at the cloth's real size (`fabric-scale.ts`).
    stampFabricUvScale({ meshes, toGarment })
    // Before the graph comes apart: the rig reads each mesh's place in it.
    const shapeRig = createShapeRig({ root, meshes, map: clothDetail ? null : shapeMap })
    const tree = detachChildren({ object: root })

    return { tree, meshes, baseMaterials, shapeRig, toGarment }
  }, [clothDetail, scene, shapeMap])

  // Trims anywhere, on a design that has them, or while the Trims tool is open to add some.
  const trimsTool = useEditorStore((state) => picking && state.createStep === 'design' && state.designTool === 'trims')
  const trimsShown = !inkDocument.pattern && (hasTrims(inkDocument.trims) || trimsTool)
  // Something to resize by its corners on the garment: a picked image or word, or a pocket or button in the Trims tool.
  const resizing = useEditorStore(
    (state) =>
      picking &&
      state.mode === 'design' &&
      state.createStep === 'design' &&
      (state.designTool === 'trims' ? Boolean(GarmentTrims && state.selectedTrimId && !['collar', 'cuffs', 'hem'].includes(state.selectedTrimId)) : Boolean(state.selectedLayerId)),
  )

  // Colour blend areas: the points' handles, in the Patterns step, on a blend.
  const blendHandles = useEditorStore(
    (state) => picking && state.mode === 'design' && state.createStep === 'design' && state.designTool === 'patterns' && state.garmentBase?.kind === 'blend',
  )

  // Parametric shape: the studio's slider preview while dragging, else the document's.
  const shapePreview = useEditorStore((state) => state.shapePreview)
  const shape = picking && shapePreview ? shapePreview : inkDocument.shape

  useLayoutEffect(() => {
    if (shapeRig.apply({ shape })) {
      invalidate()
    }
  }, [invalidate, shape, shapeRig])

  useEffect(() => () => shapeRig.dispose(), [shapeRig])

  // Faster picking (`mesh-bvh.ts`), loaded only where something picks, so
  // the read-only views (share, landing, thumbnails) never download it.
  // Until it lands, a raycast tests each triangle: the same hits, slower.
  useEffect(() => {
    if (!picking) {
      return
    }

    let current = true
    import('../../lib/mesh-bvh')
      .then(({ accelerateRaycast }) => {
        if (current) {
          meshes.forEach((mesh) => accelerateRaycast({ mesh }))
        }
      })
      .catch(() => {})

    return () => {
      current = false
    }
  }, [meshes, picking])

  // On a figure, the cloth eases out over its bust and hips; after the shape,
  // and undone before the shape changes again.
  const fitTo = useContext(GarmentFitContext)

  useLayoutEffect(() => {
    if (!fitTo) {
      return
    }

    const before = meshes.map((mesh) => mesh.geometry)
    const fitted = fitGarment({
      ...fitTo,
      parts: meshes.map((mesh, index) => ({
        name: mesh.name,
        positions: garmentSpacePositions({ geometry: before[index]!, toGarment: toGarment[index]! }),
      })),
    }).positions
    const after = meshes.map((mesh, index) => {
      const back = new Matrix4().copy(toGarment[index]!).invert()
      const point = new Vector3()
      const positions = fitted[index]!

      for (let at = 0; at < positions.length; at += 3) {
        point.fromArray(positions, at).applyMatrix4(back).toArray(positions, at)
      }

      const geometry = before[index]!.clone()
      geometry.setAttribute('position', new BufferAttribute(positions, 3))
      applyFollowedNormals({ geometry, original: before[index]! })
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      mesh.geometry = geometry
      return geometry
    })
    invalidate()

    return () => {
      meshes.forEach((mesh, index) => {
        if (mesh.geometry === after[index]) {
          mesh.geometry = before[index]!
        }
        after[index]!.dispose()
      })
      invalidate()
    }
  }, [fitTo, invalidate, meshes, shape, shapeRig, toGarment])

  useLayoutEffect(() => {
    applyLiveOverrides({
      meshes,
      baseMaterials,
      overrides,
      maps: loadedMaps,
      animate: picking,
      surface,
    })

    // After the overrides, which can swap a mesh's material for a new one.
    // With no fabric chosen, the cloth's relief is its own (the built tee's
    // knit, or a model's own normal map) or the studio's Surface choice; a
    // chosen fabric's relief (or none) wins over both. The cloth's own map is
    // kept on the material the first time, so "Fabric's own" puts it back
    // (tester, 22 Nov: Surface changed nothing on a plain tee).
    const chosen = surface === 'preset' ? null : resolveDetail({ surface })

    for (const mesh of meshes) {
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!(material instanceof MeshStandardMaterial) || material.userData.detailId !== undefined) {
          continue
        }

        if (!ownNormalMaps.has(material)) {
          ownNormalMaps.set(material, material.normalMap ?? null)
        }

        const modelOwn = ownNormalMaps.get(material) ?? null
        const uvMm = typeof mesh.userData.fabricUvMm === 'number' ? mesh.userData.fabricUvMm : undefined
        const own = modelOwn ?? (clothDetail ? detailNormalMapAt({ id: 'knit', uvMm }) : null)
        const next = surface === 'preset' ? own : chosen ? detailNormalMapAt({ id: chosen.id, uvMm }) : null
        const label = surface === 'preset' ? (modelOwn ? 'own' : own ? 'knit' : 'none') : (chosen?.id ?? 'none')

        if (material.normalMap !== next || material.userData.clothDetail !== label) {
          material.normalMap = next
          material.normalScale.set(chosen?.scale ?? 1, chosen?.scale ?? 1)
          material.userData.clothDetail = label
          material.needsUpdate = true
        }
      }
    }

    // The overrides made new materials (a colour, fabric or Surface change,
    // or the cloth detail), which carry no print shader: the print goes back
    // on them now, in the same commit, so no frame shows the cloth bare. It
    // was bound only when the print itself changed, so the design vanished
    // from the 3D garment until the next stroke or a reload (client, 19 Dec).
    const bound = boundInk.current

    if (bound && bound.meshes === meshes) {
      bindInkMap({ meshes, inkMap: bound.texture, printUv: bound.printUv })
    }

    // Sheer cloth shows the body behind it, not its own inside (`sheer-depth.ts`).
    syncSheerDepth({ meshes, scene: stage })

    // The studio's garment reports its cloth, so the 3D look is checkable.
    if (picking) {
      useGarmentMaterialProbe.setState({ probe: readGarmentMaterial({ meshes }) })
    }

    lerpClock.current = picking ? 0 : 1
    invalidate()
  }, [baseMaterials, clothDetail, invalidate, loadedMaps, meshes, overrides, picking, stage, surface])

  useEffect(() => () => removeSheerDepth({ meshes }), [meshes])

  useLayoutEffect(() => {
    if (typeof document === 'undefined') {
      return
    }

    const fullSize = inkDocument.atlasSize ?? 512
    // A mark dragged on a large atlas draws a half-size draft while it moves.
    const draft = picking && activeLayerEdit !== null && !activeStroke && fullSize >= DRAFT_MIN_ATLAS
    const atlasSize = draft ? fullSize / 2 : fullSize
    const ref = draft ? draftRef : atlasRef

    const paint = ({ inFrame }: { inFrame: boolean }) => {
      if (!ref.current) {
        const canvas = document.createElement('canvas')
        canvas.width = atlasSize
        canvas.height = atlasSize
        const texture = new CanvasTexture(canvas)
        texture.colorSpace = SRGBColorSpace
        // Print fidelity (collaborator point 8, 6 Dec): the canvas holds
        // premultiplied pixels, so they go up as they are and filter without
        // a dark or pale rim (`INK_OVER` in apply-ink.ts); and the cloth turns
        // away at its sides and hems, where plain trilinear filtering reached
        // for mip levels blurred far past the print's edges.
        texture.premultiplyAlpha = true
        texture.anisotropy = maxAnisotropy
        texture.needsUpdate = true
        ref.current = texture
      }

      const texture = ref.current
      // Whether this drawing is the whole design, asked before it is drawn:
      // asking can find a face newly loaded, which moves the font version,
      // so the drawing below is then made afresh with the word in it rather
      // than taken from the cache without it (collaborator point 8, 6 Dec:
      // a word added just before publishing missing from the stills). A
      // face found loaded while drawing only leaves this saying 'loading'
      // until the redraw it brings.
      const state = artworkState({ document: inkDocument, images: layerImages, imagesSettled })
      const buffer = (draft ? draftAtlas : liveAtlas)({
        // The version now, not this render's: a face can land between.
        fontVersion: textFacesVersion(),
        document: applyLayerEdit({
          document: inkDocument,
          edit: picking ? activeLayerEdit : null,
        }),
        extraStroke: picking ? activeStroke : null,
        extraStrokeLayerId: picking ? liveStrokeLayerId({ stroke: activeStroke }) : undefined,
        images: layerImages,
        // Words wait for their face here; the 2D panel shows them meanwhile.
        pendingText: 'skip',
        ...(inkDocument.atlasSize ? { width: atlasSize, height: atlasSize } : {}),
      })
      const canvas = texture.image as HTMLCanvasElement
      const context = canvas.getContext('2d')

      // A side picked from its tab is lit for a moment: the tint lands only on
      // that piece, since nothing else prints into its part of the atlas.
      const flashing = picking && panelFlash && inkDocument.panelUv?.[panelFlash] ? panelFlash : null
      const flashRect = flashing ? atlasSourceRect({ panel: flashing, width: buffer.width, height: buffer.height, rects: inkDocument.panelUv }) : null
      let ring: Ring | null = null

      if (outlinedPanel && outlineTriangles && inkDocument.panelUv?.[outlinedPanel]) {
        const source = atlasSourceRect({ panel: outlinedPanel, width: buffer.width, height: buffer.height, rects: inkDocument.panelUv })
        const width = Math.max(1, Math.round(source.sourceWidth))
        const height = Math.max(1, Math.round(source.sourceHeight))
        const lineWidth = activeOutlineWidth({ atlasWidth: buffer.width })
        const image = panelOutline({
          src: outlineKey,
          panel: outlinedPanel,
          triangles: outlineTriangles,
          width,
          height,
          color: ACTIVE_OUTLINE_COLOR,
          lineWidth,
          minLength: lineWidth * OUTLINE_MIN_LENGTH_WIDTHS,
        })

        if (image) {
          ring = { image, x: source.sourceX, y: source.sourceY, width, height, opacity: outlineOpacity }
        }
      }

      // A live stroke or a dragged mark reports the pixels it changed since
      // the last frame. When the canvas holds that frame, with the same tint
      // on top, only that rectangle is repainted, plus the outline's if only
      // it changed (its fade): on a phone a whole 2048 px atlas per pen move
      // was most of the cost (4 Dec).
      const flashKey = [flashing, flashRect?.sourceX, flashRect?.sourceY]
      const last = lastPaint.current.get(texture)
      const sized = canvas.width === buffer.width && canvas.height === buffer.height
      const region =
        sized && last && last.pixels === buffer.pixels && last.flashKey.every((value, index) => Object.is(value, flashKey[index]))
          ? repaintRegion({ dirty: buffer.dirty ?? null, before: last.ring, after: ring })
          : null
      lastPaint.current.set(texture, { pixels: buffer.pixels, flashKey, ring })

      if (!sized) {
        canvas.width = buffer.width
        canvas.height = buffer.height
      }

      if (context && !(region && (region.x1 <= region.x0 || region.y1 <= region.y0))) {
        const image = new ImageData(buffer.pixels as Uint8ClampedArray<ArrayBuffer>, buffer.width, buffer.height)

        if (region) {
          context.putImageData(image, 0, 0, region.x0, region.y0, region.x1 - region.x0, region.y1 - region.y0)
          context.save()
          context.beginPath()
          context.rect(region.x0, region.y0, region.x1 - region.x0, region.y1 - region.y0)
          context.clip()
        } else {
          context.putImageData(image, 0, 0)
        }

        if (flashRect) {
          context.fillStyle = 'rgba(224, 20, 31, 0.22)'
          context.fillRect(flashRect.sourceX, flashRect.sourceY, flashRect.sourceWidth, flashRect.sourceHeight)
        }

        if (ring) {
          context.save()
          context.globalAlpha = ring.opacity
          context.drawImage(ring.image, ring.x, ring.y, ring.width, ring.height)
          context.restore()
        }

        if (region) {
          context.restore()
        }

        texture.needsUpdate = true
      }

      // While designing, the cloth keeps its ink map even with nothing on it,
      // as it did when the outline was always drawn: unbinding it on a blank
      // garment brought back a stale uniform (F, 5 Dec; apply-ink.ts).
      const hasInk =
        documentHasInk({ document: inkDocument }) ||
        Boolean(picking && activeStroke) ||
        Boolean(flashing) ||
        Boolean(ring) ||
        (designing && !capturingAngles)
      const inkMap = hasInk ? texture : null

      // A drag's frames keep the same texture: binding it again only makes
      // every cloth material check its program each frame.
      const printUv = Boolean(inkDocument.panelUv)

      if (!draft || boundInk.current?.texture !== inkMap || boundInk.current.meshes !== meshes || boundInk.current.printUv !== printUv) {
        bindInkMap({
          meshes,
          inkMap,
          printUv,
        })
        boundInk.current = { texture: inkMap, meshes, printUv }
      }

      // Unprinted trim (the neck rib, cuffs, hem bands) follows a gradient or blend base.
      if (printUv && !draft) {
        tintUnprinted({ meshes, colorAt: inkMap ? baseColorSampler({ document: inkDocument }) : null })
      }

      if (!inFrame) {
        invalidate()
      }

      // Only the studio's own document has a revision to be current for.
      const editor = useEditorStore.getState()

      if (inkDocument === editor.document) {
        useAtlasBuild.setState({
          build: {
            document: inkDocument,
            canonical: getCanonicalDocument(),
            revision: editor.revision,
            compilerVersion: ATLAS_COMPILER_VERSION,
            state,
          },
        })
      }
    }

    // A drag paints in the frame that shows it, once however many moves
    // came in since; anything else paints now, as it always has.
    if (draft) {
      pendingPaint.current = () => paint({ inFrame: true })
      invalidate()
      return
    }

    pendingPaint.current = null
    paint({ inFrame: false })
    // `loadedMaps`: a fabric's maps land after the pick and the cloth's
    // materials are rebuilt with them, so the print is bound again.
  }, [activeLayerEdit, activeStroke, capturingAngles, designing, draftAtlas, imagesSettled, inkDocument, invalidate, layerImages, liveAtlas, loadedMaps, maxAnisotropy, meshes, outlineKey, outlineOpacity, outlineTriangles, outlinedPanel, panelFlash, picking, textFaces])

  // A drag's paint, before the frame is drawn.
  useFrame(() => {
    const paint = pendingPaint.current

    if (paint) {
      pendingPaint.current = null
      paint()
    }
  })

  // Nothing is on screen to be current once this form goes.
  useEffect(() => () => useAtlasBuild.setState({ build: null }), [])

  // The studio's garment is what "3D model (GLB)" saves (`export/garment-glb.ts`).
  useEffect(() => {
    if (!picking) {
      return
    }

    setStudioGarment({ meshes })
    return () => clearStudioGarment({ meshes })
  }, [meshes, picking])

  // Switching garments otherwise leaves these on the GPU.
  useEffect(
    () => () => {
      atlasRef.current?.dispose()
      atlasRef.current = null
      draftRef.current?.dispose()
      draftRef.current = null

      // Only what was bound to these meshes: a new drape's meshes (Pattern
      // mode) are bound before this runs, and forgetting theirs left the
      // next Surface or colour change nothing to print again (19 Dec).
      if (boundInk.current?.meshes === meshes) {
        boundInk.current = null
      }

      const disposed = new Set<Material>()

      for (const mesh of meshes) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          material.dispose()
          disposed.add(material)
        }
      }

      // With a fabric on, the meshes wear override materials, not the bases
      // cloned for this form (`cloneObjectMaterials`). Only standard
      // materials are cloned; any other is the loaded model's own, shared.
      for (const base of baseMaterials.values()) {
        for (const material of Array.isArray(base) ? base : [base]) {
          if (material instanceof MeshStandardMaterial && !disposed.has(material)) {
            material.dispose()
          }
        }
      }
    },
    [baseMaterials, meshes],
  )

  useFrame((_, delta) => {
    if (!picking || lerpClock.current >= 1) {
      return
    }

    lerpClock.current = Math.min(1, lerpClock.current + delta / 0.4)
    // Finish exactly on the target: with few frames (a background tab, or
    // a capture right after a change) the partial blends alone stop short,
    // leaving the garment near its old colour.
    lerpMaterials({
      meshes,
      amount: lerpClock.current >= 1 ? 1 : 0.18 + lerpClock.current * 0.35,
    })

    if (lerpClock.current < 1) {
      invalidate()
    }
  })

  return (
    <>
      <GarmentNode node={tree} picking={picking} />
      {GarmentTrims && trimsShown ? (
        <ToolSuspense quiet>
          <GarmentTrims root={tree.object} meshes={meshes} toGarment={toGarment} inkDocument={inkDocument} picking={picking} />
        </ToolSuspense>
      ) : null}
      {resizing ? (
        <ToolSuspense quiet>
          <StudioResizeHandles root={tree.object} meshes={meshes} toGarment={toGarment} inkDocument={inkDocument} />
        </ToolSuspense>
      ) : null}
      {blendHandles ? (
        <ToolSuspense quiet>
          <BlendPointHandles root={tree.object} meshes={meshes} toGarment={toGarment} inkDocument={inkDocument} />
        </ToolSuspense>
      ) : null}
    </>
  )
}
