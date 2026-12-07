import { Box, Download, FileText, Info, Scissors } from 'lucide-react'
import { useRef, useState } from 'react'
import { create } from 'zustand'

import { track } from '../../lib/assumption-events'
import { isLiveStudioCanvas } from '../../lib/capture-still'
import { cn } from '../../lib/cn'
import {
  designSheetCanvas,
  downloadCanvas,
  exportFileName,
  studioViewCanvas,
} from '../../lib/design-export'
import { useEditorStore, usePatternAvailable } from '../../lib/editor-store'
import { TRIMS } from '../../lib/studio-flags'
import { hasTrims } from '../../lib/trims/garment-trims'
import { OUTLINE_COLOR } from '../../lib/outline-view'
import { outsideVeil, panelOutline, usePanelShapes } from '../../lib/panel-shape'
import { announce } from '../../lib/studio-announcer'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { getStudioCanvas } from './PublishBar'
import { ToolbarPopover } from './SelectionToolbar'

const useDownloadImage = create<{
  withSides: boolean
  busy: boolean
  failed: boolean
  setWithSides: (input: { withSides: boolean }) => void
}>((set) => ({
  withSides: false,
  busy: false,
  failed: false,
  setWithSides: ({ withSides }) => set({ withSides }),
}))

/** The design's name for the file and the sheet's heading. */
function designTitle() {
  const state = useEditorStore.getState()
  return state.cloud?.title || state.title || ''
}

/** What goes over each flat side on a sheet: the off-garment shading, then the outline. */
function sheetOverlays() {
  const shapes = usePanelShapes.getState()
  const modelSrc = useEditorStore.getState().document.modelSrc

  return ({ panel, width, height }: { panel: string; width: number; height: number }) => {
    const triangles = modelSrc && shapes.src === modelSrc ? shapes.shapes[panel] : undefined
    return modelSrc && triangles
      ? [
          outsideVeil({ src: modelSrc, panel, triangles, width, height }),
          panelOutline({ src: modelSrc, panel, triangles, width, height, color: OUTLINE_COLOR, lineWidth: 2 }),
        ]
      : []
  }
}

type FileExport = 'model' | 'tech-pack' | 'pattern-svg' | 'pattern-dxf'

const useFileExport = create<{ busy: FileExport | null; message: string | null }>(() => ({ busy: null, message: null }))

const FILE_DONE: Record<FileExport, string> = {
  model: '3D model downloaded.',
  'tech-pack': 'Spec sheet downloaded.',
  'pattern-svg': 'Pattern pieces downloaded (SVG).',
  'pattern-dxf': 'Pattern pieces downloaded (DXF).',
}

const FILE_FAILED: Record<FileExport, string> = {
  model: 'The 3D model could not be made. Try again once the garment has loaded.',
  'tech-pack': 'The spec sheet could not be made. Try again once the 3D view has loaded.',
  'pattern-svg': 'This design has no pattern pieces to download.',
  'pattern-dxf': 'This design has no pattern pieces to download.',
}

/**
 * The design downloads (M5): the garment as a GLB, a PDF spec sheet,
 * and in Pattern mode the pieces as SVG or DXF. All made in the browser;
 * the code that makes them loads on the first click.
 */
export async function downloadDesignFile({ kind }: { kind: FileExport }) {
  if (useFileExport.getState().busy) {
    return false
  }

  useFileExport.setState({ busy: kind, message: null })

  try {
    const run = await import('../../lib/export/run-export')
    const saved =
      kind === 'model'
        ? await run.downloadModel()
        : kind === 'tech-pack'
          ? await run.downloadTechPack({
              canvas: canDownloadDesignImage() ? getStudioCanvas() : null,
              overlays: sheetOverlays(),
              onProgress: (message) => useFileExport.setState({ message }),
            })
          : run.downloadPattern({ format: kind === 'pattern-svg' ? 'svg' : 'dxf' })
    const message = saved ? FILE_DONE[kind] : FILE_FAILED[kind]
    useFileExport.setState({ message })
    announce({ message })
    return saved
  } catch (error) {
    // Kept for the console: the reason a file couldn't be made.
    console.error(error)
    useFileExport.setState({ message: FILE_FAILED[kind] })
    announce({ message: FILE_FAILED[kind] })
    return false
  } finally {
    useFileExport.setState({ busy: null })
  }
}

/** Each download's format, for its ⓘ explainer and the `download_info_opened` event. */
export type DownloadFormat = 'png' | 'glb' | 'pdf' | 'svg' | 'dxf'

/** What each file holds and what it's for, in plain words (collaborator feedback, point 9). */
export const DOWNLOAD_EXPLAINERS: Record<DownloadFormat, { name: string; contains: string; use: string }> = {
  png: {
    name: 'Image (PNG)',
    contains: 'A picture of the garment as it is on screen.',
    use: 'For posts, messages and presentations.',
  },
  glb: {
    name: '3D model (GLB)',
    contains: 'The 3D garment with its print on it.',
    use: 'Opens in 3D Viewer, Blender and AR viewers.',
  },
  pdf: {
    name: 'Spec sheet (PDF)',
    contains: 'Every colour, font and graphic, side by side.',
    use: 'To send to a printer or manufacturer.',
  },
  svg: {
    name: 'Pattern (SVG)',
    contains: 'The pattern pieces at 1:1 in millimetres, with a 10 mm seam allowance.',
    use: 'For Illustrator or Inkscape, or to print and cut.',
  },
  dxf: {
    name: 'Pattern (DXF)',
    contains: 'The same pattern pieces, in the format pattern CAD reads.',
    use: 'For CLO, Gerber or Optitex.',
  },
}

/** The ⓘ beside a download: a small panel saying what the file is and what it's for. */
export function DownloadInfo({ format }: { format: DownloadFormat }) {
  const button = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const explainer = DOWNLOAD_EXPLAINERS[format]
  const shortName = format.toUpperCase()

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`About ${shortName}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tip={`About ${shortName}`}
        data-testid={`download-info-${format}`}
        onClick={() => {
          if (!open) {
            void track({ name: 'download_info_opened', properties: { kind: format } })
          }

          setOpen(!open)
        }}
        className="-ml-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-flv-muted hover:bg-flv-soft hover:text-flv-ink aria-expanded:bg-flv-soft aria-expanded:text-flv-ink"
      >
        <Info aria-hidden className="size-4" />
      </button>
      {open && button.current ? (
        <ToolbarPopover
          anchor={button.current}
          label={`About ${explainer.name}`}
          above={false}
          onClose={({ refocus }) => {
            setOpen(false)

            if (refocus) {
              button.current?.focus()
            }
          }}
        >
          <div className="flex w-64 flex-col gap-1.5 font-body text-sm text-flv-ink" data-testid="download-info-panel">
            <p className="font-medium">{explainer.name}</p>
            <p>{explainer.contains}</p>
            <p className="text-flv-muted">{explainer.use}</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                button.current?.focus()
              }}
              className="mt-1 self-end rounded-full px-3 py-1.5 text-xs text-flv-muted underline-offset-2 hover:text-flv-ink hover:underline"
            >
              Got it
            </button>
          </div>
        </ToolbarPopover>
      ) : null}
    </>
  )
}

const fileButtonClass = () =>
  cn(
    'inline-flex min-h-11 items-center gap-2 border border-flv-line px-4 py-2 text-flv-ink hover:text-flv-accent disabled:opacity-50',
    chromeTextClass(),
  )

/** "Download files": beside Download image in Preview & Publish. */
function DownloadFiles() {
  const busy = useFileExport((state) => state.busy)
  const message = useFileExport((state) => state.message)
  const ownPattern = useEditorStore((state) => Boolean(state.document.pattern))
  // Trims anywhere on a garment that has a pattern: its pieces, with pocket pieces and button marks.
  const trimmed = useEditorStore((state) => TRIMS && hasTrims(state.document.trims))
  const patternable = usePatternAvailable()
  const hasPattern = ownPattern || (trimmed && patternable)
  const buttons: { kind: FileExport; label: string; icon: typeof Box; format: DownloadFormat }[] = [
    { kind: 'model', label: '3D model (GLB)', icon: Box, format: 'glb' },
    { kind: 'tech-pack', label: 'Spec sheet (PDF)', icon: FileText, format: 'pdf' },
    ...(hasPattern
      ? [
          { kind: 'pattern-svg' as const, label: 'Pattern (SVG)', icon: Scissors, format: 'svg' as const },
          { kind: 'pattern-dxf' as const, label: 'Pattern (DXF)', icon: Scissors, format: 'dxf' as const },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-2" data-testid="download-files">
      <p id="download-files-title" className={chromeKickerClass()}>
        Download files
      </p>
      <div role="group" aria-labelledby="download-files-title" className="flex flex-wrap items-center gap-2">
        {buttons.map(({ kind, label, icon: Icon, format }) => (
          <span key={kind} className="inline-flex items-center">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                void downloadDesignFile({ kind })
              }}
              className={fileButtonClass()}
            >
              <Icon aria-hidden className="size-4" />
              {busy === kind ? 'Preparing…' : label}
            </button>
            <DownloadInfo format={format} />
          </span>
        ))}
      </div>
      <p className={chromeMutedClass()} aria-live="polite">
        {message ??
          (hasPattern
            ? 'For presentations and pattern software. Pattern pieces are 1:1 in millimetres with a 10 mm seam allowance.'
            : 'For presentations: the garment with its print, and a PDF with every colour, font and side.')}
      </p>
    </div>
  )
}

/**
 * Saves a PNG of the 3D view as it is on screen, or (with the flat sides)
 * a sheet of the 3D view beside every side. The button below and
 * Shift + ⌘ E (`studio-keys.ts`) both come here.
 */
export async function downloadDesignImage() {
  const store = useDownloadImage.getState()

  if (store.busy) {
    return false
  }

  useDownloadImage.setState({ busy: true, failed: false })
  void track({ name: 'image_downloaded', properties: { kind: store.withSides ? 'sheet' : 'view' } })

  try {
    const view = studioViewCanvas({ canvas: getStudioCanvas() })
    const state = useEditorStore.getState()
    const title = designTitle()
    const withSides = store.withSides
    const canvas = withSides
      ? await designSheetCanvas({
          document: state.document,
          garmentId: state.garmentId,
          title,
          view,
          overlays: sheetOverlays(),
        })
      : view
    const saved = canvas
      ? await downloadCanvas({ canvas, fileName: exportFileName({ title, kind: withSides ? 'sheet' : '3d', date: new Date() }) })
      : false

    useDownloadImage.setState({ failed: !saved })
    announce({ message: saved ? 'Image downloaded.' : 'The image could not be made. Try again once the 3D view has loaded.' })
    return saved
  } finally {
    useDownloadImage.setState({ busy: false })
  }
}

/** Whether there is a 3D view to save, for the keyboard shortcut. */
export function canDownloadDesignImage() {
  return isLiveStudioCanvas({ canvas: getStudioCanvas() })
}

/** "Download image" in Preview & Publish (UX review, 26 Nov). */
export function DownloadImage() {
  const withSides = useDownloadImage((state) => state.withSides)
  const busy = useDownloadImage((state) => state.busy)
  const failed = useDownloadImage((state) => state.failed)
  const setWithSides = useDownloadImage((state) => state.setWithSides)

  return (
    <section aria-labelledby="download-image-title" className="flex w-full flex-col gap-2" data-testid="download-image">
      <p id="download-image-title" className={chromeKickerClass()}>
        Download image
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center">
          <button
            type="button"
            disabled={busy}
            aria-keyshortcuts="Shift+Meta+E Shift+Control+E"
            onClick={() => {
              void downloadDesignImage()
            }}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 border border-flv-line px-4 py-2 text-flv-ink hover:text-flv-accent disabled:opacity-50',
              chromeTextClass(),
            )}
          >
            <Download aria-hidden className="size-4" />
            {busy ? 'Preparing…' : 'Download PNG'}
          </button>
          <DownloadInfo format="png" />
        </span>
        <label className="inline-flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={withSides}
            onChange={() => setWithSides({ withSides: !withSides })}
            className="accent-[var(--color-flv-accent)]"
          />
          <span className={chromeTextClass()}>With the flat sides</span>
        </label>
      </div>
      <p className={chromeMutedClass()}>
        {failed
          ? 'The image could not be made. Try again once the 3D view has loaded.'
          : withSides
            ? 'The 3D view as it is now, beside every flat side.'
            : 'The 3D view as it is now. Turn the garment first to choose the angle.'}
      </p>
      <DownloadFiles />
    </section>
  )
}

/** The phone's Download image: one round button on the 3D stage, the 3D view only. */
export function DownloadImageButton() {
  const busy = useDownloadImage((state) => state.busy)

  return (
    <button
      type="button"
      disabled={busy}
      aria-label="Download image"
      data-tip="Download image"
      data-testid="download-image-button"
      onClick={() => {
        useDownloadImage.setState({ withSides: false })
        void downloadDesignImage()
      }}
      className="inline-flex size-11 items-center justify-center rounded-full border border-flv-line bg-white/95 text-flv-ink shadow-sm hover:text-flv-accent disabled:opacity-50"
    >
      <Download aria-hidden className="size-4" />
    </button>
  )
}
