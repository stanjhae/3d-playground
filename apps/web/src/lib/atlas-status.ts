import { create } from 'zustand'

import type { CanonicalDocument } from './canonical-document.ts'
import { type ContentHash, hashCanonicalDocument } from './canonical-hash.ts'
import type { DesignDocument } from './design-document.ts'
import { listLayerSrcs } from './layer-images.ts'
import { textFaceState } from './text-faces.ts'
import { textLines } from './text-style.ts'

/**
 * Whether the atlas on the 3D garment is the whole of the current document
 * (R01 #164). Words wait for their font and images for their bytes, so an atlas
 * can be up to date and still be missing artwork; the preview says so, and
 * publishing waits rather than photograph it.
 *
 * Builds run synchronously from the document, and image decodes drop a batch
 * that a newer one replaced (`loadLayerImages`), so an older build can't land
 * after a newer one. The tag is what lets a reader check this one is current.
 */

/**
 * Bump when the same document would draw differently. The golden atlas test
 * (`atlas-goldens.test.ts`) fails until it is bumped, and stored renders
 * carry it so an older drawing can be told apart (C2).
 */
// 3: fills and base patterns on model-based garments are laid out in the
// model's print space, so they match at the seams (print fidelity, 6 Dec).
export const ATLAS_COMPILER_VERSION = 3

/**
 * `fallback`: everything is drawn, but a font missed its load, so some words
 * are in a stand-in. `error`: an image is missing from the drawing.
 */
export type ArtworkState = 'loading' | 'ready' | 'fallback' | 'error'

export function artworkState({
  document,
  images,
  imagesSettled,
  faceState = textFaceState,
}: {
  document: DesignDocument
  images: Record<string, unknown>
  /** The batch for this document's images has finished, loaded or not. */
  imagesSettled: boolean
  faceState?: typeof textFaceState
}): ArtworkState {
  let loading = !imagesSettled
  let failed = imagesSettled && listLayerSrcs({ document }).some((src) => !images[src])
  let standIn = false

  for (const layer of document.layers) {
    if (!layer.visible) {
      continue
    }

    if (layer.kind === 'graphic' && layer.missing) {
      failed = true
    }

    if (layer.kind === 'text' && layer.content.trim()) {
      const state = faceState({ face: layer.face, text: textLines(layer.content).join('\n'), bold: layer.bold, italic: layer.italic })
      loading ||= state === 'loading'
      standIn ||= state === 'failed'
    }
  }

  return loading ? 'loading' : failed ? 'error' : standIn ? 'fallback' : 'ready'
}

export type AtlasBuild = {
  /** The document this atlas was drawn from. */
  document: DesignDocument
  /** The saved form of that document, which names its template. */
  canonical: CanonicalDocument
  revision: number
  compilerVersion: number
  state: ArtworkState
}

/** What an atlas was drawn from, in the terms a saved version uses. */
export type AtlasStamp = {
  contentHash: ContentHash
  template: CanonicalDocument['template']
  compilerVersion: number
}

export const useAtlasBuild = create<{ build: AtlasBuild | null }>(() => ({ build: null }))

/** What the current atlas means for this document at this revision. */
export function atlasBuildState({
  build,
  document,
  revision,
  canonical,
}: {
  build: AtlasBuild | null
  document: DesignDocument
  revision: number
  /** When given, the build must be drawn for this document's template. Publish also compares content hashes (`atlasStamp`). */
  canonical?: CanonicalDocument
}): ArtworkState {
  return !build ||
    build.document !== document ||
    build.revision !== revision ||
    build.compilerVersion !== ATLAS_COMPILER_VERSION ||
    (canonical !== undefined &&
      (build.canonical.template.id !== canonical.template.id ||
        build.canonical.template.version !== canonical.template.version))
    ? 'loading'
    : build.state
}

/** The stamp for a build: its content hash, template and compiler. */
export async function atlasStamp({ build }: { build: AtlasBuild }): Promise<AtlasStamp> {
  return {
    contentHash: await hashCanonicalDocument({ document: build.canonical }),
    template: { id: build.canonical.template.id, version: build.canonical.template.version },
    compilerVersion: build.compilerVersion,
  }
}

/** Resolves when the atlas is settled for the document `current` returns, or on `timeoutMs`. */
export function waitForCurrentAtlas({
  current,
  timeoutMs = 15_000,
}: {
  current: () => { document: DesignDocument; revision: number; canonical?: CanonicalDocument }
  timeoutMs?: number
}): Promise<ArtworkState> {
  const state = () => atlasBuildState({ build: useAtlasBuild.getState().build, ...current() })

  return new Promise((resolve) => {
    if (state() !== 'loading') {
      resolve(state())
      return
    }

    const finish = () => {
      clearTimeout(timer)
      stop()
      resolve(state())
    }
    const timer = setTimeout(finish, timeoutMs)
    const stop = useAtlasBuild.subscribe(() => {
      if (state() !== 'loading') {
        finish()
      }
    })
  })
}

/**
 * How long a load runs before the 3D view says so. A graphic fetched over
 * the network took longer than the old 400 ms on beta, and the note came
 * up after every add (client clip 4, 11 Dec).
 */
export const ATLAS_LOADING_NOTE_DELAY_MS = 1500

/** What the 3D view says while it isn't the whole design (R01 #164). */
export function atlasNoteMessage({ state, showLoading }: { state: ArtworkState; showLoading: boolean }) {
  switch (state) {
    case 'error':
      return 'Some artwork could not load, so the 3D preview is incomplete. Reload the page to try again.'
    case 'fallback':
      return 'A font could not load, so some words use a stand-in. Reload the page to try again.'
    case 'loading':
      return showLoading ? 'Loading artwork…' : null
    default:
      return null
  }
}
