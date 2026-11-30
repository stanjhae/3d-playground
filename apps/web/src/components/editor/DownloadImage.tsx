import { Box, Download, FileText, Scissors } from 'lucide-react'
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
import { useEditorStore } from '../../lib/editor-store'
import { OUTLINE_COLOR } from '../../lib/outline-view'
import { outsideVeil, panelOutline, usePanelShapes } from '../../lib/panel-shape'
import { announce } from '../../lib/studio-announcer'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { getStudioCanvas } from './PublishBar'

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
  'tech-pack': 'Tech pack downloaded.',
  'pattern-svg': 'Pattern pieces downloaded (SVG).',
  'pattern-dxf': 'Pattern pieces downloaded (DXF).',
}

const FILE_FAILED: Record<FileExport, string> = {
  model: 'The 3D model could not be made. Try again once the garment has loaded.',
  'tech-pack': 'The tech pack could not be made. Try again once the 3D view has loaded.',
  'pattern-svg': 'This design has no pattern pieces to download.',
  'pattern-dxf': 'This design has no pattern pieces to download.',
}

/**
 * The production downloads (M5): the garment as a GLB, a PDF tech pack,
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

const fileButtonClass = () =>
  cn(
    'inline-flex min-h-11 items-center gap-2 border border-flv-line px-4 py-2 text-flv-ink hover:text-flv-accent disabled:opacity-50',
    chromeTextClass(),
  )

/** "Download files": beside Download image in Preview & Publish. */
function DownloadFiles() {
  const busy = useFileExport((state) => state.busy)
  const message = useFileExport((state) => state.message)
  const hasPattern = useEditorStore((state) => Boolean(state.document.pattern))
  const buttons: { kind: FileExport; label: string; icon: typeof Box }[] = [
    { kind: 'model', label: '3D model (GLB)', icon: Box },
    { kind: 'tech-pack', label: 'Tech pack (PDF)', icon: FileText },
    ...(hasPattern
      ? [
          { kind: 'pattern-svg' as const, label: 'Pattern (SVG)', icon: Scissors },
          { kind: 'pattern-dxf' as const, label: 'Pattern (DXF)', icon: Scissors },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-2" data-testid="download-files">
      <p id="download-files-title" className={chromeKickerClass()}>
        Download files
      </p>
      <div role="group" aria-labelledby="download-files-title" className="flex flex-wrap items-center gap-2">
        {buttons.map(({ kind, label, icon: Icon }) => (
          <button
            key={kind}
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
        ))}
      </div>
      <p className={chromeMutedClass()} aria-live="polite">
        {message ??
          (hasPattern
            ? 'For presentations and production. Pattern pieces are 1:1 in millimetres with a 10 mm seam allowance.'
            : 'For presentations and production: the garment with its print, and a PDF with every colour, font and side.')}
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
      title="Download image"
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
