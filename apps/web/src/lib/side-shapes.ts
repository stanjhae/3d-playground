import { useEffect } from 'react'

import type { DesignDocument, PanelId } from './design-document'
import { type PanelOutlines, loadPanelOutlines, outlinePoints } from './panel-outlines'
import { type PanelShapes, type ShapeEntry, polygonsToTriangles, usePanelShapes } from './panel-shape'
import { DEFAULT_PANEL_UV } from './panel-uv'

/**
 * Which shape each flat side has, for every kind of garment, in one place:
 * the flat view, its thumbnails and tabs, the 3D side highlight and the
 * exported sheets all ask here, so they can't disagree.
 *
 * - Pattern mode (a sketched garment too): the pieces that print.
 * - A model garment: the outline kept for it, at once, then the one traced
 *   from the model when it has loaded.
 * - The first, code-built tee (`@1`–`@3`): its cloth fills each side's
 *   rectangle edge to edge, so that is its true shape.
 */
type ShapedDocument = Pick<DesignDocument, 'modelSrc' | 'pattern'>

const HOUSE_KEY = 'house'
const patternKeys = new WeakMap<object, string>()

/** Names the garment whose shapes a document draws: its pattern's, its model's, or the code-built tee's. */
export function sideShapeKey({ document }: { document: ShapedDocument }): string {
  const pattern = document.pattern?.pattern

  if (!pattern) {
    return document.modelSrc ?? HOUSE_KEY
  }

  let key = patternKeys.get(pattern)

  if (!key) {
    const text = JSON.stringify([pattern.basis, pattern.pieces])
    key = `pattern:${text.length}:${hashString(text)}`
    patternKeys.set(pattern, key)
  }

  return key
}

/** A short, stable tag for a string (FNV-1a), for cache keys. */
function hashString(text: string) {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(36)
}

/** The whole rectangle, both triangles. */
const FULL_SIDE = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]

export function houseSideShapes(): PanelShapes {
  return Object.fromEntries(Object.keys(DEFAULT_PANEL_UV).map((panel) => [panel, FULL_SIDE]))
}

/** Every side's outline as kept per template (`public/panel-outlines.json`), for the model a document renders on; null when none is kept. */
export function storedSideShapes({ outlines, modelSrc }: { outlines: PanelOutlines; modelSrc: string }): PanelShapes | null {
  const entry = Object.values(outlines).find((outline) => outline.model === modelSrc)

  if (!entry) {
    return null
  }

  const shapes = Object.entries(entry.panels)
    .map(([panel, polygons]) => [panel, polygonsToTriangles(polygons.map(outlinePoints))] as const)
    .filter(([, triangles]) => triangles.length > 0)

  return shapes.length > 0 ? Object.fromEntries(shapes) : null
}

/**
 * Finds a document's side shapes if they aren't known yet, and keeps them.
 * Never throws: when nothing can be had (offline), the garment is marked
 * failed, so the sides say so rather than pass a rectangle off as cloth.
 */
export async function ensureSideShapes({ document }: { document: ShapedDocument }): Promise<ShapeEntry | null> {
  const src = sideShapeKey({ document })
  const known = () => usePanelShapes.getState().entries[src] ?? null

  if (known()) {
    return known()
  }

  const { setShapes, setFailed } = usePanelShapes.getState()

  try {
    if (document.pattern) {
      // The pattern families stay out of the main bundle.
      const { patternSideShapes } = await import('./pattern/pattern-side-shapes')
      setShapes({ src, shapes: patternSideShapes({ render: document.pattern }), source: 'pattern' })
    } else if (document.modelSrc) {
      const outlines = await loadPanelOutlines()
      const shapes = outlines ? storedSideShapes({ outlines, modelSrc: document.modelSrc }) : null

      if (shapes) {
        setShapes({ src, shapes, source: 'stored' })
      } else {
        setFailed({ src })
      }
    } else {
      setShapes({ src, shapes: houseSideShapes(), source: 'house' })
    }
  } catch {
    setFailed({ src })
  }

  return known()
}

/** Keeps a mounted view's side shapes loaded (while `when`), trying again once back online. */
export function useLoadSideShapes({ document, when = true }: { document: ShapedDocument; when?: boolean }) {
  const src = sideShapeKey({ document })

  useEffect(() => {
    if (!when) {
      return
    }

    const load = () => void ensureSideShapes({ document })
    load()
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `src` names the shapes; the document is new at every edit
  }, [src, when])
}

/**
 * - `shaped`: the side's outline is known; `triangles` is it.
 * - `pending`: it is on its way.
 * - `empty`: the garment is known and nothing on it prints on this side.
 * - `missing`: it could not be loaded.
 */
export type SideShapeState = 'shaped' | 'pending' | 'empty' | 'missing'

export type SideShape = {
  state: SideShapeState
  triangles: number[] | null
  /** Names this outline for the mask and line caches: a kept one and a traced one differ a little. */
  key: string
}

export function sideShapeOf({ src, entry, failed, panel }: { src: string; entry: ShapeEntry | undefined; failed: boolean; panel: PanelId }): SideShape {
  const triangles = entry?.shapes[panel] ?? null
  const state = triangles ? 'shaped' : entry ? 'empty' : failed ? 'missing' : 'pending'
  return { state, triangles, key: entry ? `${src}#${entry.source}` : src }
}

/** One side's shape on a document, as it stands; `useLoadSideShapes` loads it. */
export function useSideShape({ document, panel }: { document: ShapedDocument; panel: PanelId }): SideShape {
  const src = sideShapeKey({ document })
  const entry = usePanelShapes((state) => state.entries[src])
  const failed = usePanelShapes((state) => state.failed === src)
  return sideShapeOf({ src, entry, failed, panel })
}
