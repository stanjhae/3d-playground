import { captureAngleStills } from '../capture-still.ts'
import { designAtlasCanvas, designSheetCanvas, downloadBlob, exportFileName, SHEET_ATLAS_SIZE } from '../design-export.ts'
import { activeTemplate, getCanonicalDocument, uploadedAssetOf, useEditorStore, type AngleCameraPreset } from '../editor-store.ts'
import { getGarment } from '../garments.ts'
import { requireDrape } from '../pattern-drape-status.ts'
import { naturalSize } from '../image-size.ts'
import { artworkPlacements } from './artwork-placement.ts'
import { garmentGlb } from './garment-glb.ts'
import { patternDxf } from './pattern-dxf.ts'
import { exportPieces, gradedExport } from './pattern-pieces.ts'
import { patternNestSvg, patternSvg } from './pattern-svg.ts'
import type { CanonicalPattern } from '../pattern/pattern-document.ts'
import { jpegBytesOf, jpegSize } from './pdf-writer.ts'
import { getStudioGarment, getStudioTrims } from './studio-garment.ts'
import { panelLabelOf, panelScaleOf } from '../trims/panel-scale.ts'
import { hasTrims } from '../trims/garment-trims.ts'
import { patternWithGarmentTrims } from '../trims/trims-pattern.ts'
import { patternTemplateFor } from '../pattern/templates.ts'
import { startPattern } from '../pattern/start-pattern.ts'
import { techPackPdf, type TechPackPicture } from './tech-pack.ts'
import { techPackSpec } from './tech-pack-spec.ts'
import { withoutTrims } from '../pattern/trims.ts'
import { TRIMS } from '../studio-flags.ts'
import { exportCredit } from '../licence-credit.ts'
import { publicationStatusFor, usePublicationStatus } from '../publication-status.ts'

/**
 * The studio's downloads beyond the PNG (M5), run in the browser: nothing
 * is sent anywhere. Loaded on first use (`DownloadImage.tsx`), so none of
 * it is in the studio's first load.
 */

type Overlays = Parameters<typeof designSheetCanvas>[0]['overlays']

function designTitle() {
  const state = useEditorStore.getState()
  return state.cloud?.title || state.title || ''
}

function save({ data, type, kind, extension }: { data: BlobPart; type: string; kind: 'model' | 'spec-sheet' | 'pattern' | 'graded-pattern'; extension: 'glb' | 'pdf' | 'svg' | 'dxf' }) {
  return downloadBlob({ blob: new Blob([data], { type }), fileName: exportFileName({ title: designTitle(), kind, date: new Date(), extension }) })
}

/**
 * Who a download credits and what it allows: the open design's live
 * publication, as the studio last read it. Unpublished, or not yet known,
 * it is "the designer", all rights reserved.
 */
function credit() {
  const designId = useEditorStore.getState().cloud?.designId ?? null
  const status = publicationStatusFor({ current: usePublicationStatus.getState().current, designId })
  return exportCredit({
    publication: status.status === 'known' ? status.publication : null,
    year: new Date().getFullYear(),
    origin: window.location.origin,
  })
}

/** The pattern as the studio drapes it: its trims only while they're on (`VITE_FLP_TRIMS`). */
function currentPattern() {
  const pattern = useEditorStore.getState().document.pattern?.pattern
  return pattern ? (TRIMS ? pattern : withoutTrims(pattern)) : null
}

/**
 * The pattern a pattern download draws: the design's own, or, for a
 * design with trims anywhere on a garment that has a pattern, the
 * garment's pattern with each pocket and button on its piece.
 */
function downloadSource(): CanonicalPattern | null {
  const own = currentPattern()
  const document = getCanonicalDocument()

  if (own || !TRIMS || !hasTrims(document.trims)) {
    return own
  }

  const template = patternTemplateFor({ templateId: document.template.id, templateVersion: document.template.version })
  const pattern = startPattern({ document })
  return template && pattern ? patternWithGarmentTrims({ template, pattern, trims: document.trims! }) : null
}

/** One size (the sample size the pattern is drawn in), or every size graded from it. */
export type PatternSizes = 'one' | 'all'

/** The garment as shown, print baked in; in Pattern mode, once the drape has landed (throws `DrapeNotReady` if it doesn't). */
export async function downloadModel() {
  if (useEditorStore.getState().document.pattern) {
    await requireDrape({ timeoutMs: 60_000 })
  }

  const meshes = getStudioGarment()

  if (!meshes || meshes.length === 0) {
    return false
  }

  const document = useEditorStore.getState().document
  const atlas = await designAtlasCanvas({ document, size: Math.max(SHEET_ATLAS_SIZE, document.atlasSize ?? 0) })
  // The trims beside the garment: Pattern mode's on the drape, or trims anywhere, as drawn.
  const trims = TRIMS ? getStudioTrims() : null
  return save({ data: await garmentGlb({ meshes, trims, atlas, credit: credit() }), type: 'model/gltf-binary', kind: 'model', extension: 'glb' })
}

/** What a graded download couldn't keep true, in words for the panel (no sizes named): seams by the pieces they join, pieces by name. */
export type GradedDownload = { seams: string[]; pieces: string[] }

/**
 * Every pattern piece at 1:1 in millimetres, as SVG or AAMA DXF: in the
 * sample size, or graded XS to XXL (a DXF block per piece per size; an
 * SVG nest of every size's cut line). Graded, it says what failed the
 * seam check, and is downloaded all the same with that noted in the file.
 */
export function downloadPattern({ format, sizes = 'one' }: { format: 'svg' | 'dxf'; sizes?: PatternSizes }): boolean | GradedDownload {
  const pattern = downloadSource()

  if (!pattern) {
    return false
  }

  const title = designTitle()
  const { copyright } = credit()

  if (sizes === 'all') {
    const { sizes: graded, check } = gradedExport({ pattern })
    const saved =
      format === 'svg'
        ? save({ data: patternNestSvg({ sizes: graded, title, check, copyright }), type: 'image/svg+xml', kind: 'graded-pattern', extension: 'svg' })
        : save({ data: patternDxf({ sizes: graded, title, check, copyright }), type: 'application/dxf', kind: 'graded-pattern', extension: 'dxf' })
    return saved && { seams: [...new Set(check.seams.map((seam) => seam.between))], pieces: [...new Set(check.pieces.map((piece) => piece.name))] }
  }

  const pieces = exportPieces({ pattern })
  return format === 'svg'
    ? save({ data: patternSvg({ pieces, title, copyright }), type: 'image/svg+xml', kind: 'pattern', extension: 'svg' })
    : save({ data: patternDxf({ pieces, title, copyright }), type: 'application/dxf', kind: 'pattern', extension: 'dxf' })
}

const VIEWS: { preset: AngleCameraPreset; caption: string }[] = [
  { preset: 'front', caption: 'Front' },
  { preset: 'threeQuarter', caption: 'Three-quarter' },
  { preset: 'back', caption: 'Back' },
]

/**
 * The spec sheet's 3D views: 4:5 like the published stills, but large
 * enough to print sharp across a third of an A4 page (expert audit P1-3:
 * the 480 px stills printed soft).
 */
export const TECH_PACK_VIEW = { width: 1200, height: 1500 } as const

/** Each placed image and word measured on the cloth, an upload with its pixels (for its ppi); null off the canonical garments. */
async function placementsNow() {
  const { document } = useEditorStore.getState()
  const template = activeTemplate()

  // Only a canonical design says which pictures are uploads; others leave the table out.
  if (!template) {
    return null
  }

  const uploads = new Map<string, { width: number; height: number } | null>()

  for (const layer of document.layers) {
    if (layer.kind === 'graphic' && uploadedAssetOf({ layerId: layer.id })) {
      uploads.set(layer.id, layer.src ? await naturalSize({ src: layer.src }) : null)
    }
  }

  return artworkPlacements({ document, template, uploads })
}

function canvasPicture(canvas: HTMLCanvasElement): TechPackPicture | null {
  const jpeg = jpegBytesOf(canvas.toDataURL('image/jpeg', 0.9))
  return jpeg ? { jpeg, width: canvas.width, height: canvas.height } : null
}

/** The 3D views, the flat sides, the specification and any pattern pieces, as one PDF. */
export async function downloadTechPack({ canvas, overlays, onProgress }: { canvas: HTMLCanvasElement | null; overlays?: Overlays; onProgress?: (message: string) => void }) {
  const editor = useEditorStore.getState()
  const title = designTitle()
  onProgress?.('Rendering the 3D views…')
  const stills = canvas
    ? await captureAngleStills({
        canvas,
        setCameraPreset: editor.setCameraPreset,
        setCapturingAngles: editor.setCapturingAngles,
        restorePreset: editor.cameraPreset,
        presets: VIEWS.map((view) => view.preset),
        frame: TECH_PACK_VIEW,
      })
    : []
  // A view that couldn't be read is left out, so captions follow the views kept only when all came back.
  const views = stills.flatMap((still, index) => {
    const jpeg = jpegBytesOf(still)
    // A view that fell back to the studio's own seat is the published stills' size.
    const size = jpeg ? jpegSize(jpeg) : null
    return jpeg && size ? [{ jpeg, ...size, caption: stills.length === VIEWS.length ? VIEWS[index]!.caption : undefined }] : []
  })
  onProgress?.('Drawing the flat sides…')
  const state = useEditorStore.getState()
  const sheet = await designSheetCanvas({ document: state.document, garmentId: state.garmentId, title, view: null, overlays })
  const sides = sheet ? canvasPicture(sheet) : null
  // The graded sampling draft comes from the pattern the pieces are drawn from; without one, the sheet says what it leaves out.
  const pattern = currentPattern()
  const pieces = pattern ? exportPieces({ pattern }) : []
  const sections = techPackSpec({
    document: getCanonicalDocument(),
    overrides: state.document.overrides,
    garmentLabel: getGarment({ garmentId: state.garmentId }).label,
    pieces,
    pattern,
    collar: pattern?.trims?.collar ?? null,
    placements: await placementsNow(),
    garmentTrims:
      TRIMS && !state.document.pattern && state.document.trims
        ? { trims: state.document.trims, panelLabel: (panel) => panelLabelOf({ panel }), scaleOf: (panel) => panelScaleOf({ panel }) }
        : null,
  })
  // A published design's sheet names its designer; an unpublished one names nobody.
  const bytes = techPackPdf({ title, date: new Date(), views, sides, sections, pieces, designer: credit().creator })
  return save({ data: bytes as Uint8Array<ArrayBuffer>, type: 'application/pdf', kind: 'spec-sheet', extension: 'pdf' })
}
