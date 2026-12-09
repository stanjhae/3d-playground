import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { Color, DoubleSide, type Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SRGBColorSpace } from 'three'

import { addSkin, isSkin, removeSkin, type Skin, skinStale } from '../../lib/cloth-skin'
import type { DrapedMesh } from '../../lib/cloth/drape-job'
import { useFitViewStore } from '../../lib/fit-view-store'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { linkKey, usePatternLink } from '../../lib/pattern/pattern-link'
import { linkHighlight } from '../../lib/pattern/pattern-link-mesh'
import { strainColor, strainLevels } from '../../lib/pattern/strain'

/** The draped cloth's mesh, as `buildPatternScene` names it. */
const CLOTH_NAME = 'body-pattern'

/** The link's highlight: the studio's accent, as the 2D sheet's selection. */
const LINK_COLOR = '#e0141f'

/** The drawn cloth under `root` that this drape made (same vertex count), if it's up. */
function drawnCloth(root: Group | null, mesh: DrapedMesh): Mesh | null {
  let found: Mesh | null = null

  root?.traverse((object) => {
    if (!found && object instanceof Mesh && !isSkin(object) && object.name === CLOTH_NAME && object.geometry.getAttribute('position')?.count === mesh.positions.length / 3) {
      found = object
    }
  })

  return found
}

/**
 * Pattern mode's views over the draped cloth (Phase D), each a skin on the
 * cloth `SeatedForm` draws, so they follow it however it's re-fitted:
 * - **The strain map**, on the fit map's switch: each vertex's strain against
 *   the flat pattern (`strain.ts`), on the Global or Fabric scale.
 * - **The pattern link**: what's hovered or selected in the pattern editor,
 *   lit on the cloth (`pattern-link.ts`).
 *
 * Built when their inputs change, never per frame. Studio only, and never in
 * a captured still.
 */
export function PatternOverlays({
  root,
  mesh,
  pattern,
  strain,
  linked,
}: {
  root: RefObject<Group | null>
  mesh: DrapedMesh
  pattern: CanonicalPattern
  /** Show the strain map when it's switched on. */
  strain: boolean
  /** Light what the pattern editor points at. */
  linked: boolean
}) {
  const invalidate = useThree((state) => state.invalidate)
  const strainOn = useFitViewStore((state) => strain && state.fitMap)
  const scale = useFitViewStore((state) => state.strainScale)
  const link = usePatternLink((state) => (linked ? (state.hover ?? state.selected) : null))
  const key = linkKey(link)

  // Linear vertex colours from the sRGB ramp, as the legend draws it.
  const colors = useMemo(() => {
    if (!strainOn) return null
    const levels = strainLevels({ mesh, pattern, scale })
    const out = new Float32Array(levels.length * 3)
    const color = new Color()

    levels.forEach((level, v) => {
      const [r, g, b] = strainColor({ level })
      color.setRGB(r, g, b, SRGBColorSpace)
      out[v * 3] = color.r
      out[v * 3 + 1] = color.g
      out[v * 3 + 2] = color.b
    })

    return out
  }, [mesh, pattern, scale, strainOn])

  // The link's triangles, each vertex in the accent at its weight (a seam fades out from its run).
  const highlight = useMemo(() => {
    if (!link) return null
    const { triangles, weight } = linkHighlight({ mesh, pattern, link })
    const accent = new Color(LINK_COLOR)
    const rgba = new Float32Array(weight.length * 4)
    weight.forEach((w, v) => rgba.set([accent.r, accent.g, accent.b, w], v * 4))
    return { triangles, rgba }
  }, [mesh, pattern, key]) // eslint-disable-line react-hooks/exhaustive-deps
  const triangles = highlight?.triangles ?? null

  const materials = useMemo(
    () => ({
      strain: new MeshLambertMaterial({
        vertexColors: true,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        // Colours read as the legend's, not tone-mapped.
        toneMapped: false,
      }),
      link: new MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        toneMapped: false,
      }),
    }),
    [],
  )

  useEffect(
    () => () => {
      materials.strain.dispose()
      materials.link.dispose()
    },
    [materials],
  )

  // On-demand rendering: a new map or highlight asks for the frame that builds it.
  useEffect(() => invalidate(), [colors, invalidate, triangles])

  const skins = useRef<{ strain: Skin | null; link: Skin | null }>({ strain: null, link: null })
  /** What each skin was built from, so a change rebuilds it. */
  const built = useRef<{ strain: unknown; link: unknown }>({ strain: null, link: null })

  const clear = (which: 'strain' | 'link') => {
    const skin = skins.current[which]
    if (skin) removeSkin(skin)
    skins.current[which] = null
    built.current[which] = null
  }

  // Dropped with the drape (a new one gets its own), and on the way out.
  useEffect(
    () => () => {
      clear('strain')
      clear('link')
      usePatternLink.getState().setLit(null)
      invalidate()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mesh],
  )

  useFrame(() => {
    const source = drawnCloth(root.current, mesh)
    const sources = source ? [source] : []
    let changed = false

    for (const which of ['strain', 'link'] as const) {
      const want = which === 'strain' ? colors : highlight
      const skin = skins.current[which]

      if (skin && (skinStale(skin, sources) || built.current[which] !== want)) {
        clear(which)
        changed = true
      }

      if (!skins.current[which] && want && source) {
        skins.current[which] =
          which === 'strain'
            ? addSkin({ source, material: materials.strain, name: 'strain-map', color: colors! })
            : addSkin({ source, material: materials.link, name: 'pattern-link', index: triangles!, color: highlight!.rgba, colorSize: 4 })
        // The link draws over the strain map.
        skins.current[which]!.mesh.renderOrder = which === 'link' ? 2 : 1
        built.current[which] = want
        changed = true
      }
    }

    if (!changed) return

    const lit = skins.current.link && link && triangles ? { link, pieces: [...new Set(Array.from(triangles, (v) => mesh.pieceIds[mesh.pieceOf[v]!]!))].sort(), triangles: triangles.length / 3 } : null
    usePatternLink.getState().setLit(lit)
    invalidate()
  })

  return null
}
