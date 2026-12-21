import { type CanonicalDocument, readCanonicalDocument } from './canonical-document'
import { type DesignSummary, getDesignVersion, getOwnedDesign, getPublication } from './flp-api/client'
import { type PublicationStatus, isLivePublication } from './flp-api/contract'
import { publicImagePath } from './flp-api/publication'
import type { DraftThumbnailResponse } from './flp-api/thumbnail'
import { getDraftThumbnail, onDraftThumbnailStored, thumbnailUploadSettled } from './flp-api/thumbnail-client'
import { FRONT_OUTLINES } from './front-outlines.gen'
import { decodeDocumentImages } from './layer-images'
import { LIBRARY_ASSET_SOURCES } from './library-assets'
import { type AtlasBuffer, rasterizeLayers } from './paint-atlas'
import { atlasSourceRect } from './panel-uv'
import { fitDocumentToPrintFaces } from './print-face'
import { toRenderDocument } from './render-projection'
import { resolveUploadedSources } from './uploaded-images'
import { thumbnailBackfill } from './thumbnail-backfill'
import { type GarmentShape, NEUTRAL_SHAPE } from './garment-shape-params'

/**
 * The picture on a My Studio card (P3; 3D for drafts, collaborator point
 * 13). In order:
 * 1. `render`: the published front view, when the published version is the latest;
 * 2. `draft`: the owner's private 3D front still, taken in the studio as
 *    autosave goes quiet (`startDraftThumbnails`), or drawn by My Studio
 *    itself while idle (`thumbnail-backfill.ts`);
 * 3. `still`: a flat front drawn here from the latest saved version by the
 *    atlas renderer, until its 3D still is drawn (beta audit 6 Dec: designs
 *    nobody reopened stayed flat), and for pattern designs.
 * Pictures are kept in memory for the page session.
 */

export type DesignThumbnail = { kind: 'render' | 'draft' | 'still'; src: string }

const ATLAS_SIZE = 512
const STILL_WIDTH = 240
const STILL_HEIGHT = 260

const cache = new Map<string, Promise<DesignThumbnail | null>>()

/** Thumbnails follow the saved version: a new save makes a new key. */
export function thumbnailKey({ design }: { design: DesignSummary }) {
  return `${design.id}:${design.headSeq ?? 0}:${design.visibility}`
}

/**
 * What a card shows while its thumbnail key changes: the picture for this
 * key once it's loaded, and until then the last one loaded for the same
 * design, so publishing or unpublishing never drops it back to the
 * placeholder in between.
 */
export function keptThumbnail({
  loaded,
  key,
}: {
  loaded: { key: string; thumbnail: DesignThumbnail | null } | null
  key: string
}) {
  if (!loaded) {
    return null
  }

  const sameDesign = loaded.key.split(':')[0] === key.split(':')[0]
  return loaded.key === key || sameDesign ? loaded.thumbnail : null
}

/** The stored front view, but only when the published version is the latest. */
export function storedRenderSrc({
  publication,
  headSeq,
}: {
  publication: { slug: string; status: PublicationStatus; seq: number | null } | null
  headSeq: number | null
}) {
  if (!publication || !isLivePublication({ status: publication.status }) || publication.seq === null || publication.seq !== headSeq) {
    return null
  }

  // The garment's front, even when it was published on a figure: thumbnails
  // keep the print large and every card framed alike (`published-pictures.ts`).
  return publicImagePath({ slug: publication.slug, seq: publication.seq })
}

/**
 * Which picture a card shows (collaborator point 13): the published front
 * view if it is of the latest version, else the stored 3D draft still (of
 * the latest version or, until the next one is taken, an earlier one), else
 * the flat still drawn from the latest version.
 */
export function pickThumbnail({
  headSeq,
  publication,
  draft,
}: {
  headSeq: number | null
  publication: { slug: string; status: PublicationStatus; seq: number | null } | null
  draft: Pick<DraftThumbnailResponse, 'seq' | 'url'> | null
}): { kind: 'render' | 'draft'; src: string } | { kind: 'still' } | null {
  if (headSeq === null) {
    return null
  }

  const render = storedRenderSrc({ publication, headSeq })

  if (render) {
    return { kind: 'render', src: render }
  }

  // A still of a version this design doesn't have yet can't be right.
  if (draft?.url && draft.seq !== null && draft.seq <= headSeq) {
    return { kind: 'draft', src: draft.url }
  }

  return { kind: 'still' }
}

export function baseColorOf({ document }: { document: CanonicalDocument }) {
  return document.base.kind === 'solid' ? document.base.color : document.base.colors[0]
}

/**
 * The tee outline's corners, as fractions of the still, following the
 * design's shape (shape v1): sleeves stretch from the shoulder, the hem
 * moves, the body widens below the armpits and the neckline dips. From the
 * front the wearer's left sleeve is on screen right. May reach past 0–1;
 * `teeStillScale` fits it back in.
 */
export function teeOutlinePoints({ shape }: { shape?: GarmentShape }) {
  const s = { ...NEUTRAL_SHAPE, ...shape }
  const sleeve = ({ shoulder, armpit, cuffTop, cuffBottom, length }: Record<'shoulder' | 'armpit' | 'cuffTop' | 'cuffBottom', [number, number]> & { length: number }) => {
    const reach = 1 + length
    return {
      top: [shoulder[0] + (cuffTop[0] - shoulder[0]) * reach, shoulder[1] + (cuffTop[1] - shoulder[1]) * reach] as [number, number],
      bottom: [armpit[0] + (cuffBottom[0] - armpit[0]) * reach, armpit[1] + (cuffBottom[1] - armpit[1]) * reach] as [number, number],
    }
  }
  const right = sleeve({ shoulder: [0.86, 0.12], armpit: [0.8, 0.33], cuffTop: [0.99, 0.34], cuffBottom: [0.83, 0.41], length: s.leftSleeveLength })
  const left = sleeve({ shoulder: [0.14, 0.12], armpit: [0.2, 0.33], cuffTop: [0.01, 0.34], cuffBottom: [0.17, 0.41], length: s.rightSleeveLength })
  const hem = 0.33 + 0.64 * (1 + s.bodyLength)
  const half = 0.3 * (1 + s.bodyWidth)

  return {
    neck: { left: [0.36, 0.04], dip: [0.5, 0.13 + 0.4 * s.necklineDepth], right: [0.64, 0.04] } as const,
    body: [
      [0.86, 0.12],
      right.top,
      right.bottom,
      [0.8, 0.33],
      [0.5 + half, hem],
      [0.5 - half, hem],
      [0.2, 0.33],
      left.bottom,
      left.top,
      [0.14, 0.12],
    ] as [number, number][],
  }
}

/** How far a shaped still shrinks (about its top centre) to fit its box. */
export function teeStillScale({ shape }: { shape?: GarmentShape }) {
  const { body } = teeOutlinePoints({ shape })
  const reach = Math.max(...body.map(([x]) => Math.abs(x - 0.5))) / 0.49
  const depth = Math.max(...body.map(([, y]) => y)) / 0.97
  return 1 / Math.max(1, reach, depth)
}

/** A crew-neck tee outline in a `width` × `height` box, in the design's shape. */
export function teeOutline({ width, height, shape }: { width: number; height: number; shape?: GarmentShape }) {
  const x = (fraction: number) => fraction * width
  const y = (fraction: number) => fraction * height
  const { neck, body } = teeOutlinePoints({ shape })
  const path = new Path2D()
  path.moveTo(x(neck.left[0]), y(neck.left[1]))
  // `dip` is the curve's control point; neutral is the plain crew neck.
  path.quadraticCurveTo(x(neck.dip[0]), y(neck.dip[1]), x(neck.right[0]), y(neck.right[1]))

  for (const [px, py] of body) {
    path.lineTo(x(px), y(py))
  }

  path.closePath()
  return path
}

/**
 * Where the front panel sits in a `width` × `height` still: across the tee's
 * body from the shoulders, or, on any other garment, the panel itself at its
 * true shape, as large as fits with a margin.
 */
export function stillFrontBox({
  tee,
  aspect,
  width,
  height,
  extent = PANEL_EXTENT,
}: {
  tee: boolean
  aspect: number
  width: number
  height: number
  /** How far the drawing reaches past the panel, in panel shares (a hood, sleeves). */
  extent?: StillExtent
}) {
  if (tee) {
    const bodyWidth = width * 0.6
    return { x: width * 0.2, y: height * 0.04, width: bodyWidth, height: bodyWidth / aspect }
  }

  const across = extent.right - extent.left
  const up = extent.top - extent.bottom
  const fit = Math.min((width * 0.84) / (aspect * across), (height * 0.9) / up)
  const boxWidth = fit * aspect
  return {
    x: (width - boxWidth * across) / 2 - extent.left * boxWidth,
    y: (height - fit * up) / 2 + (extent.top - 1) * fit,
    width: boxWidth,
    height: fit,
  }
}

type StillExtent = { left: number; right: number; bottom: number; top: number }
const PANEL_EXTENT: StillExtent = { left: 0, right: 1, bottom: 0, top: 1 }

/**
 * What a garment's still adds around its front panel so the card reads as
 * that garment (2 Dec): the hoodie's front panel alone has drop shoulders
 * and no hood, so its card looked like a tee. `behind` is drawn under the
 * panel in the cloth colour, `seams` faintly over it; all in panel shares,
 * y up, fitted to the traced outline of the same template.
 */
type StillExtras = { extent: StillExtent; behind: readonly (readonly [number, number])[][]; seams: readonly (readonly [number, number])[][] }

const mirrored = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => [1 - x, y] as const)
const HOODIE_SLEEVE = [
  [0.05, 0.88],
  [-0.12, 0.18],
  [-0.13, 0.06],
  [0.02, 0.05],
  [0.03, 0.17],
  [0.15, 0.58],
] as const
const HOODIE_CUFF = [
  [-0.125, 0.15],
  [0.027, 0.14],
] as const

const HOODIE_STILL: StillExtras = {
  extent: { left: -0.13, right: 1.13, bottom: 0, top: 1.17 },
  behind: [
    // The hood, down at the back of the neck.
    [
      [0.24, 0.88],
      [0.22, 0.98],
      [0.235, 1.05],
      [0.27, 1.1],
      [0.33, 1.14],
      [0.41, 1.16],
      [0.5, 1.165],
      [0.59, 1.16],
      [0.67, 1.14],
      [0.73, 1.1],
      [0.765, 1.05],
      [0.78, 0.98],
      [0.76, 0.88],
    ],
    [...HOODIE_SLEEVE],
    mirrored(HOODIE_SLEEVE),
  ],
  seams: [
    [...HOODIE_CUFF],
    mirrored(HOODIE_CUFF),
    // Drawstrings, and the front pouch pocket.
    [
      [0.44, 0.92],
      [0.43, 0.74],
    ],
    [
      [0.56, 0.92],
      [0.57, 0.74],
    ],
    [
      [0.24, 0.1],
      [0.32, 0.34],
      [0.68, 0.34],
      [0.76, 0.1],
    ],
  ],
}

/** A place on the hoodie @1's flat front (54 × 63 cm), on @2's wrapped one (75 × 68 cm, the hem band under it). */
const onWrappedHoodie = ([x, y]: readonly [number, number]) => [0.5 + ((x - 0.5) * 54) / 75.1, (y * 63.1 + 4) / 67.6] as const
const WRAPPED_SLEEVE = [
  [0.09, 0.82],
  [-0.17, 0.2],
  [-0.18, 0.09],
  [-0.05, 0.08],
  [-0.04, 0.2],
  [0.2, 0.6],
] as const
const WRAPPED_CUFF = [
  [-0.172, 0.19],
  [-0.041, 0.18],
] as const

export const STILL_EXTRAS: Readonly<Record<string, StillExtras>> = {
  'hoodie@1': HOODIE_STILL,
  // The wrapped front runs on round the sides, so its sleeves hang outside it, from the shoulders' ends.
  'hoodie@2': {
    extent: { left: -0.2, right: 1.2, bottom: 0, top: onWrappedHoodie([0, 1.17])[1] },
    behind: [HOODIE_STILL.behind[0]!.map(onWrappedHoodie), [...WRAPPED_SLEEVE], mirrored(WRAPPED_SLEEVE)],
    seams: [[...WRAPPED_CUFF], mirrored(WRAPPED_CUFF), ...HOODIE_STILL.seams.slice(2).map((points) => points.map(onWrappedHoodie))],
  },
}

/** What a design's still adds around its front panel; null for most garments. */
export function stillExtrasOf({ template }: { template: { id: string; version: number } }) {
  return STILL_EXTRAS[`${template.id}@${template.version}`] ?? null
}

/** Panel-share points (y up) as a path in `box`, closed or open. */
function pointsPath({ points, box, closed }: { points: readonly (readonly [number, number])[]; box: { x: number; y: number; width: number; height: number }; closed: boolean }) {
  const path = new Path2D()
  points.forEach(([px, py], index) => {
    const x = box.x + px * box.width
    const y = box.y + (1 - py) * box.height

    if (index === 0) {
      path.moveTo(x, y)
    } else {
      path.lineTo(x, y)
    }
  })

  if (closed) {
    path.closePath()
  }

  return path
}

/** A panel outline with softened corners. */
function panelOutline({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const path = new Path2D()
  path.roundRect(x, y, width, height, Math.min(width, height) * 0.08)
  return path
}

/**
 * The front panel's own outline for a design's template (tester pass 3),
 * traced from its model (`front-outlines.gen.ts`); null when there is none.
 * Without it, a card showed a plain rectangle of the cloth colour, which on
 * a new white garment read as a blank picture.
 */
export function frontOutlineOf({ template }: { template: { id: string; version: number } }) {
  return FRONT_OUTLINES[`${template.id}@${template.version}`]?.polygons ?? null
}

/** Panel-space polygons (y up) drawn into `box`. */
function polygonOutline({ polygons, box }: { polygons: readonly (readonly number[])[]; box: { x: number; y: number; width: number; height: number } }) {
  const path = new Path2D()

  for (const polygon of polygons) {
    for (let at = 0; at + 1 < polygon.length; at += 2) {
      const x = box.x + polygon[at]! * box.width
      const y = box.y + (1 - polygon[at + 1]!) * box.height

      if (at === 0) {
        path.moveTo(x, y)
      } else {
        path.lineTo(x, y)
      }
    }

    path.closePath()
  }

  return path
}

/**
 * Draws the front panel and returns a PNG data URL: onto a tee shape for the
 * tee, and as the garment's own front panel for every other garment, cut
 * from that garment's own print atlas.
 */
function drawStill({
  atlas,
  color,
  aspect,
  tee,
  shape,
  frontOutline = null,
  extras = null,
}: {
  atlas: AtlasBuffer
  color: string
  aspect: number
  tee: boolean
  shape?: GarmentShape
  /** The front panel's own outline (`frontOutlineOf`); a rounded rectangle without one. */
  frontOutline?: readonly (readonly number[])[] | null
  /** A hood, sleeves and seams around the panel (`stillExtrasOf`). */
  extras?: StillExtras | null
}) {
  const source = document.createElement('canvas')
  source.width = atlas.width
  source.height = atlas.height
  source.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(atlas.pixels), atlas.width, atlas.height), 0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = STILL_WIDTH
  canvas.height = STILL_HEIGHT
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const drawnExtras = tee ? null : extras
  const box = stillFrontBox({ tee, aspect, width: STILL_WIDTH, height: STILL_HEIGHT, extent: drawnExtras?.extent })
  const outline = tee
    ? teeOutline({ width: STILL_WIDTH, height: STILL_HEIGHT, shape })
    : frontOutline
      ? polygonOutline({ polygons: frontOutline, box })
      : panelOutline(box)
  // A long sleeve or hem shrinks the whole still to fit, about its top centre.
  const fit = tee ? teeStillScale({ shape }) : 1
  context.translate((STILL_WIDTH * (1 - fit)) / 2, 0)
  context.scale(fit, fit)
  context.lineWidth = 1.5
  context.strokeStyle = 'rgba(17, 17, 17, 0.28)'

  // A hood and sleeves under the panel, in the cloth colour.
  for (const points of drawnExtras?.behind ?? []) {
    const part = pointsPath({ points, box, closed: true })
    context.fillStyle = color
    context.fill(part)
    context.stroke(part)
  }

  context.save()
  context.clip(outline)
  context.fillStyle = color
  context.fillRect(0, 0, STILL_WIDTH, STILL_HEIGHT)
  // The front panel at its true shape.
  const front = atlasSourceRect({ panel: 'front', width: atlas.width, height: atlas.height, rects: atlas.panelUv })
  context.drawImage(
    source,
    front.sourceX,
    front.sourceY,
    front.sourceWidth,
    front.sourceHeight,
    box.x,
    box.y,
    box.width,
    box.height,
  )
  context.restore()
  context.stroke(outline)

  if (drawnExtras) {
    context.save()
    context.lineWidth = 1
    context.strokeStyle = 'rgba(17, 17, 17, 0.2)'

    for (const points of drawnExtras.seams) {
      context.stroke(pointsPath({ points, box, closed: false }))
    }

    context.restore()
  }

  return canvas.toDataURL('image/png')
}

async function drawFromHead({ designId }: { designId: string }): Promise<DesignThumbnail | null> {
  const opened = await getOwnedDesign({ designId })

  if (!opened.ok || !opened.data.head) {
    return null
  }

  return drawFromDocument({ content: opened.data.head.content })
}

/**
 * A saved version's flat front, for its row in version history: drawn here
 * from the version's own stored document, like a card's, and kept for the
 * page session. Versions never change, so neither does the picture.
 */
export function versionThumbnail({ designId, seq }: { designId: string; seq: number }) {
  return cached({
    key: `${designId}:v${seq}`,
    load: async () => {
      const result = await getDesignVersion({ designId, seq })
      const checked = result.ok ? readCanonicalDocument({ value: result.data.content }) : null
      return checked?.ok ? drawFromDocument({ content: checked.document }) : null
    },
  })
}

const free = (sources: string[]) => sources.forEach((url) => URL.revokeObjectURL(url))

/**
 * A stored document as the studio opens it (a wide front print kept to the
 * front, `print-face.ts`), with its images decoded, and the image URLs to
 * free once it is drawn.
 */
async function projectDocument({ content, fabric }: { content: CanonicalDocument; fabric: boolean }) {
  const uploaded = await resolveUploadedSources({ document: content, fabric })
  const sources = Object.values(uploaded)

  try {
    const projected = toRenderDocument({
      document: fitDocumentToPrintFaces({ document: content }),
      assetSources: { ...LIBRARY_ASSET_SOURCES, ...uploaded },
    })
    return { ...projected, images: await decodeDocumentImages({ document: projected.document }), sources }
  } catch (error) {
    free(sources)
    throw error
  }
}

async function drawFromDocument({ content }: { content: CanonicalDocument }): Promise<DesignThumbnail | null> {
  // A flat still draws the print and the garment colour, never the cloth's maps.
  const { document: projected, images, sources } = await projectDocument({ content, fabric: false })

  try {
    const atlas = rasterizeLayers({ document: projected, width: ATLAS_SIZE, height: ATLAS_SIZE, images })
    const src = drawStill({
      atlas,
      color: baseColorOf({ document: content }),
      aspect: projected.panelAspects?.front ?? 6 / 7,
      tee: projected.garmentId === 'tee',
      shape: projected.shape,
      frontOutline: frontOutlineOf({ template: content.template }),
      extras: stillExtrasOf({ template: content.template }),
    })
    return src ? { kind: 'still', src } : null
  } finally {
    free(sources)
  }
}

/**
 * Version `seq` of a design as its backfilled 3D still draws it
 * (`ThumbnailBackfill`): the render document, the stage's framing as the
 * studio frames it without a figure, and the image URLs to free after. Null
 * when it isn't the latest version any more, is a pattern design (drawn
 * from a drape made on the studio's device), or an image won't load.
 */
export async function backfillDocument({ designId, seq }: { designId: string; seq: number }) {
  const opened = await getOwnedDesign({ designId })
  const read = opened.ok && opened.data.head?.seq === seq ? readCanonicalDocument({ value: opened.data.head.content }) : null

  if (!read?.ok || read.document.pattern) {
    return null
  }

  // Its images decoded here too, so the garment's own load finds them at hand.
  const { document, missingAssets, sources } = await projectDocument({ content: read.document, fabric: true })

  if (missingAssets.length > 0) {
    free(sources)
    return null
  }

  const framing: 'garment' | 'figure' = document.garmentId === 'tee' && !document.modelSrc ? 'garment' : 'figure'
  return { document, framing, sources }
}

async function loadThumbnail({ design, key }: { design: DesignSummary; key: string }): Promise<DesignThumbnail | null> {
  if (design.headSeq === null) {
    return null
  }

  // A still taken as the studio closed may still be on its way.
  await thumbnailUploadSettled({ designId: design.id })
  const [publication, draft] = await Promise.all([
    design.visibility !== 'private' ? getPublication({ designId: design.id }) : null,
    getDraftThumbnail({ designId: design.id }),
  ])
  const picked = pickThumbnail({
    headSeq: design.headSeq,
    publication: publication?.ok ? publication.data.publication : null,
    draft: draft.ok ? draft.data : null,
  })

  if (!picked) {
    return null
  }

  if (picked.kind !== 'still') {
    // A signed URL expires: load it afresh once it is close to.
    if (picked.kind === 'draft' && draft.ok && draft.data.expiresIn > 0) {
      forgetLater({ key, ms: Math.max(0, draft.data.expiresIn - 120) * 1000 })
    }

    // Ready once it has loaded: until then the card keeps its placeholder, or
    // the picture before, never an empty box (beta audit 6 Dec). One that
    // won't load (a slow or failed request just after publishing) gives way
    // to the flat front, so the card always shows the design.
    const loads = await new Promise((resolve) => {
      const image = new Image()
      image.onload = () => resolve(true)
      image.onerror = () => resolve(false)
      image.src = picked.src
    })

    if (loads) {
      return picked
    }
  }

  // Flat for now: a 3D still of this version is drawn while My Studio is idle.
  thumbnailBackfill.request({ designId: design.id, seq: design.headSeq })
  return drawFromHead({ designId: design.id })
}

/** One load per saved version; a failure can be tried again later. */
export function designThumbnail({ design }: { design: DesignSummary }) {
  const key = thumbnailKey({ design })
  return cached({ key, load: () => loadThumbnail({ design, key }) })
}

function forgetLater({ key, ms }: { key: string; ms: number }) {
  setTimeout(() => {
    cache.delete(key)
  }, ms)
}

/** Every picture kept for a design, so its next card load reads the newest. */
export function forgetDesignThumbnails({ designId }: { designId: string }) {
  for (const key of [...cache.keys()]) {
    if (key.split(':')[0] === designId) {
      cache.delete(key)
    }
  }
}

if (typeof window !== 'undefined') {
  onDraftThumbnailStored(forgetDesignThumbnails)
}

function cached({ key, load }: { key: string; load: () => Promise<DesignThumbnail | null> }) {
  const existing = cache.get(key)

  if (existing) {
    return existing
  }

  const loading = load().catch(() => null)
  cache.set(key, loading)
  void loading.then((result) => {
    if (!result) {
      cache.delete(key)
    }
  })
  return loading
}

