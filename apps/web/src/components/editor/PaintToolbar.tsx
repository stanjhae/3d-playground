import { useId, useRef, useState } from 'react'

import { textInkFor } from '../../lib/cloth-color'
import { Brush, Eraser, ImagePlus, PaintBucket, Rotate3d, Trash2 } from 'lucide-react'

import { cn } from '../../lib/cn'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { useEditorStore } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import { garmentPanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { TEXT_FACES } from '../../lib/design-document'
import { selectedTextLayer } from '../../lib/layer-hit'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'
import { isSafeLayerSrc } from '../../lib/look-thumbnail'
import { INK_COLORS, TYPE_SIZES } from '../../lib/paint-colors'
import {
  chromeMutedClass,
  chromeTextClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { uploadForStudio } from '../../lib/uploaded-images'
import { uploadablePng } from '../../lib/uploadable-png'
import {
  CLOUD_UPLOAD_LIMITS,
  GUEST_UPLOAD_LIMITS,
  UPLOAD_ACCEPT,
  UPLOAD_MESSAGES,
  blobDataUrl,
  prepareUpload,
} from '../../lib/prepare-upload'
import { UploadsTray } from './UploadsTray'
import { ImportNotice } from './ImportNotice'
import { LimitMeter } from './LimitMeter'
import { ProColour } from './ProColour'
import { Swatch } from '../ui/Swatch'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { useSessionStore } from '../../lib/auth/session-store'
import { ARTWORK_RIGHTS_COPY, artworkRightsConfirmed, confirmArtworkRights } from '../../lib/artwork-rights'
import { track } from '../../lib/assumption-events'

function toolButtonClass({ selected }: { selected: boolean }) {
  return cn('min-h-11 border px-3', chromeTextClass(), {
    'border-flv-accent text-flv-accent': selected,
    'border-flv-line text-flv-muted hover:text-flv-accent': !selected,
  })
}

export function PaintToolbar({
  tools = 'all',
}: {
  tools?: 'all' | 'ink' | 'text' | 'upload'
}) {
  const paintTool = useEditorStore((state) => state.paintTool)
  const paintColor = useEditorStore((state) => state.paintColor)
  const paintWidth = useEditorStore((state) => state.paintWidth)
  const paintOpacity = useEditorStore((state) => state.paintOpacity)
  const paintHardness = useEditorStore((state) => state.paintHardness)
  const setPaintTool = useEditorStore((state) => state.setPaintTool)
  const rotateView = useEditorStore((state) => state.rotateView)
  const setRotateView = useEditorStore((state) => state.setRotateView)
  const setPaintColor = useEditorStore((state) => state.setPaintColor)
  const setPaintWidth = useEditorStore((state) => state.setPaintWidth)
  const setPaintOpacity = useEditorStore((state) => state.setPaintOpacity)
  const setPaintHardness = useEditorStore((state) => state.setPaintHardness)
  const clearInk = useEditorStore((state) => state.clearInk)
  const paintPanel = useEditorStore((state) => state.paintPanel)
  const garmentId = useEditorStore((state) => state.garmentId)
  // Clearing is confirmed and limited to one panel (#159).
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [customColourOpen, setCustomColourOpen] = useState(
    () => !INK_COLORS.some((color) => color.value.toLowerCase() === paintColor.toLowerCase()),
  )
  const panelLabel =
    garmentPanels({ garmentId }).find((panel) => panel.id === paintPanel)?.label ?? HOUSE_COPY.front
  const addGraphic = useEditorStore((state) => state.addGraphic)
  const addUploadedImage = useEditorStore((state) => state.addUploadedImage)
  const addPattern = useEditorStore((state) => state.addPattern)
  const v2Tee = useEditorStore((state) => isCanonicalGarment({ garmentId: state.garmentId }))
  const textFace = useEditorStore((state) => state.textFace)
  const textScale = useEditorStore((state) => state.textScale)
  const setTextColor = useEditorStore((state) => state.setTextColor)
  // The ink the next word takes: picked, or one that reads on the cloth.
  const textInk = useEditorStore((state) => textInkFor({ textColor: state.textColor, document: state.document }))
  const typeDraft = useEditorStore((state) => state.typeDraft)
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId)
  const documentState = useEditorStore((state) => state.document)
  const setTextFace = useEditorStore((state) => state.setTextFace)
  const setTextScale = useEditorStore((state) => state.setTextScale)
  const setTypeDraft = useEditorStore((state) => state.setTypeDraft)
  const addText = useEditorStore((state) => state.addText)
  const updateLayer = useEditorStore((state) => state.updateLayer)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [artworkError, setArtworkError] = useState<string | null>(null)
  // First upload in this browser for this account: asked once whether the
  // artwork is theirs to use. A dropped file waits here for the answer.
  const ownerId = useSessionStore((state) => state.account?.userId ?? null)
  const [askingRights, setAskingRights] = useState<{ file: File | null } | null>(null)
  const cloudDesign = useEditorStore((state) => state.cloud !== null)
  const [uploading, setUploading] = useState(false)
  // Counts this session's uploads, so the tray lists the newest first.
  const [uploadsSeen, setUploadsSeen] = useState(0)
  const [uploadNote, setUploadNote] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const uploadHelpId = useId()

  /**
   * One path for every picked or dropped image: SVGs drawn to PNG, anything
   * too big or of a type the store won't keep redrawn to fit (prepare-upload),
   * then a cloud design uploads it and a guest's draft keeps it inline.
   */
  async function placeFile({ file }: { file: File }) {
    setArtworkError(null)
    setUploadNote(null)
    setUploading(true)

    try {
      const drawn = await uploadablePng({ file })

      if (!drawn.ok) {
        setArtworkError(cloudDesign ? `Upload failed: ${drawn.message}` : drawn.message)
        return
      }

      const prepared = await prepareUpload({
        file: drawn.file,
        name: file.name,
        limits: cloudDesign ? CLOUD_UPLOAD_LIMITS : GUEST_UPLOAD_LIMITS,
      })

      if (!prepared.ok) {
        // Worded like every other refusal on a cloud design.
        setArtworkError(cloudDesign ? `Upload failed: ${prepared.message}` : prepared.message)
        return
      }

      const note = prepared.resized ? `Made smaller to fit: ${prepared.width} × ${prepared.height} px.` : null

      // A cloud design stores only finalized uploads (S01 #170):
      // upload first, then place the ready asset.
      if (cloudDesign) {
        const result = await uploadForStudio({ file: prepared.file })

        if (result.ok) {
          addUploadedImage(result.data)
          setUploadsSeen((count) => count + 1)
          setUploadNote(note)
        } else if (result.code !== 'account-changed') {
          setArtworkError(`Upload failed: ${result.message}`)
        }
        return
      }

      const src = await blobDataUrl({ blob: prepared.file })

      if (!src || !isSafeLayerSrc({ src })) {
        setArtworkError(UPLOAD_MESSAGES.tooBig)
        return
      }

      addGraphic({ src, aspect: prepared.width / Math.max(1, prepared.height) })
      setUploadNote(note)
    } finally {
      setUploading(false)
    }
  }
  const selectedWord = selectedTextLayer({
    document: documentState,
    selectedLayerId,
  })
  const showInk = tools === 'all' || tools === 'ink'
  const showText = tools === 'all' || tools === 'text'
  const showUpload = tools === 'all' || tools === 'upload'

  return (
    <aside className={railFrameClass()}>
      <ImportNotice />
      <LimitMeter />
      {showInk ? (
        <>
          {/* One segmented bar of icons; each names itself on hover, by keyboard and to screen readers. */}
          <div role="toolbar" aria-label="Brush tools" className="flex items-center gap-1 rounded-xl border border-flv-line bg-white p-1">
            {(
              [
                {
                  id: 'brush',
                  label: HOUSE_COPY.brush,
                  tip: 'Brush',
                  shortcut: STUDIO_SHORTCUT.brush,
                  icon: Brush,
                  on: paintTool === 'brush' && !rotateView,
                  press: () => {
                    setPaintTool({ paintTool: 'brush' })
                    setRotateView({ rotateView: false })
                  },
                },
                {
                  id: 'eraser',
                  label: HOUSE_COPY.erase,
                  tip: 'Eraser',
                  shortcut: STUDIO_SHORTCUT.erase,
                  icon: Eraser,
                  on: paintTool === 'eraser' && !rotateView,
                  press: () => {
                    setPaintTool({ paintTool: 'eraser' })
                    setRotateView({ rotateView: false })
                  },
                },
                {
                  id: 'rotate',
                  label: HOUSE_COPY.rotateView,
                  tip: HOUSE_COPY.rotateViewHint,
                  shortcut: undefined,
                  icon: Rotate3d,
                  on: rotateView,
                  press: () => setRotateView({ rotateView: !rotateView }),
                },
                ...(v2Tee
                  ? []
                  : [
                      {
                        id: 'fill',
                        label: FLV_COPY.fillTool,
                        tip: FLV_COPY.fillTool,
                        shortcut: undefined,
                        icon: PaintBucket,
                        on: paintTool === 'fill',
                        press: () => setPaintTool({ paintTool: 'fill' }),
                      },
                    ]),
              ] as const
            ).map((tool) => {
              const Icon = tool.icon
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-label={tool.label}
                  aria-pressed={tool.on}
                  data-tip={tool.tip}
                  data-shortcut={tool.shortcut}
                  onClick={tool.press}
                  className={cn('flex min-h-10 flex-1 items-center justify-center rounded-lg transition-colors', {
                    'bg-flv-soft text-flv-accent': tool.on,
                    'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !tool.on,
                  })}
                >
                  <Icon aria-hidden className="size-5" />
                </button>
              )
            })}
            <span aria-hidden className="mx-0.5 h-6 w-px bg-flv-line" />
            <button
              type="button"
              aria-label={HOUSE_COPY.clearInk}
              aria-expanded={confirmingClear}
              data-tip={`Clear ink on the ${panelLabel.toLowerCase()}`}
              onClick={() => setConfirmingClear(true)}
              className="flex min-h-10 flex-1 items-center justify-center rounded-lg text-flv-muted transition-colors hover:bg-flv-soft hover:text-flv-accent"
            >
              <Trash2 aria-hidden className="size-5" />
            </button>
          </div>
          {confirmingClear ? (
            <div
              role="group"
              aria-label={`Clear ink on the ${panelLabel.toLowerCase()}`}
              className="flex flex-wrap items-center gap-2 border border-flv-line p-2"
            >
              <p className={cn('flex-1', chromeMutedClass())}>
                Clear all ink on the {panelLabel.toLowerCase()}? Words, graphics and other panels stay. You can undo this.
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmingClear(false)}
                className={toolButtonClass({ selected: false })}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  clearInk({ panel: paintPanel })
                  setConfirmingClear(false)
                }}
                className={toolButtonClass({ selected: true })}
              >
                Clear {panelLabel.toLowerCase()}
              </button>
            </div>
          ) : null}
          <div role="group" aria-label="Brush colour" className="flex flex-wrap gap-2">
            {INK_COLORS.map((color) => (
              <Swatch
                key={color.id}
                name={color.name}
                color={color.value}
                selected={paintColor.toLowerCase() === color.value.toLowerCase()}
                onClick={() => {
                  setPaintColor({ paintColor: color.value })
                  setPaintTool({ paintTool: 'brush' })
                }}
              />
            ))}
          </div>
          {/*
            Any colour, an eyedropper and recent colours, for everyone (Pro folded in, 1 Dec),
            behind one press: a hex box under the swatches read as a form to a beginner
            (beginner audit, 10 Dec, P2-1). Open already when the brush is a colour of its own.
          */}
          <details
            open={customColourOpen}
            onToggle={(event) => setCustomColourOpen(event.currentTarget.open)}
            className="group flex flex-col gap-2"
          >
            <summary className={cn('min-h-9 cursor-pointer py-1', chromeMutedClass())}>{FLV_COPY.brushCustomColour}</summary>
            <div className="pt-2">
              <ProColour
                label="Brush colour"
                value={paintColor}
                onChange={({ color }) => {
                  setPaintColor({ paintColor: color })
                  setPaintTool({ paintTool: 'brush' })
                }}
              />
            </div>
          </details>
          <label className="flex flex-col gap-1">
            <span className={cn('flex justify-between', chromeMutedClass())}>
              <span>{FLV_COPY.brushSize}</span>
              <span aria-hidden className="tabular-nums">{Math.round(paintWidth * 1000)}</span>
            </span>
            <input
              type="range"
              min={0.01}
              max={0.06}
              step={0.002}
              value={paintWidth}
              onChange={(event) => {
                setPaintWidth({
                  paintWidth: Number.parseFloat(event.target.value),
                })
              }}
              className="w-full accent-flv-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={cn('flex justify-between', chromeMutedClass())}>
              <span>{FLV_COPY.brushOpacity}</span>
              <span aria-hidden className="tabular-nums">{Math.round(paintOpacity * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={paintOpacity}
              onChange={(event) => {
                setPaintOpacity({
                  paintOpacity: Number.parseFloat(event.target.value),
                })
              }}
              className="w-full accent-flv-accent"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={cn('flex justify-between', chromeMutedClass())}>
              <span>{FLV_COPY.brushSoftEdge}</span>
              <span aria-hidden className="tabular-nums">{Math.round((1 - paintHardness) * 100)}%</span>
            </span>
            {/* Soft edge is the brush's hardness turned round: more is softer. */}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={Math.round((1 - paintHardness) * 100) / 100}
              onChange={(event) => {
                setPaintHardness({
                  paintHardness: Math.round((1 - Number.parseFloat(event.target.value)) * 100) / 100,
                })
              }}
              className="w-full accent-flv-accent"
            />
          </label>
        </>
      ) : null}
      {showUpload ? (
        <>
          <input
            ref={fileRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''

              if (file) {
                void placeFile({ file })
              }
            }}
          />
          {/* The whole box takes a dropped file, as most editors' upload areas do (8 Dec). */}
          <div
            data-testid="upload-drop-zone"
            onDragOver={(event) => {
              if (!uploading && event.dataTransfer.types.includes('Files')) {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                setDropping(true)
              }
            }}
            onDragLeave={() => setDropping(false)}
            onDrop={(event) => {
              const file = event.dataTransfer.files[0]
              setDropping(false)

              if (!file || uploading) {
                return
              }

              event.preventDefault()

              if (!artworkRightsConfirmed({ ownerId })) {
                setAskingRights({ file })
                return
              }

              void placeFile({ file })
            }}
            className={cn(
              'flex flex-col items-center gap-2 rounded-xl border border-dashed px-3 py-4 text-center transition-colors',
              dropping ? 'border-flv-accent bg-flv-soft' : 'border-flv-line bg-white',
            )}
          >
            <ImagePlus aria-hidden className="size-6 text-flv-muted" />
            <Button
              variant="secondary"
              disabled={uploading}
              aria-describedby={uploadHelpId}
              onClick={() => {
                if (!artworkRightsConfirmed({ ownerId })) {
                  setAskingRights({ file: null })
                  return
                }

                fileRef.current?.click()
              }}
            >
              {uploading ? 'Uploading…' : HOUSE_COPY.artwork}
            </Button>
            {/* What the upload takes, said before the picker opens rather than after a refusal. */}
            <p id={uploadHelpId} className="font-body text-xs text-flv-muted">
              Or drop an image here. PNG, JPEG, WebP or SVG; a big photo is made smaller to fit. A PNG with a transparent background sits cleanest on the cloth.
            </p>
          </div>
          <ConfirmDialog
            open={askingRights !== null}
            title={ARTWORK_RIGHTS_COPY.title}
            confirmLabel={ARTWORK_RIGHTS_COPY.confirm}
            cancelLabel={ARTWORK_RIGHTS_COPY.cancel}
            onConfirm={() => {
              const dropped = askingRights?.file ?? null
              confirmArtworkRights({ ownerId })
              void track({ name: 'artwork_rights_confirmed' })
              setAskingRights(null)

              // Still inside the click, so the picker is allowed to open.
              if (dropped) {
                void placeFile({ file: dropped })
              } else {
                fileRef.current?.click()
              }
            }}
            onCancel={() => setAskingRights(null)}
          >
            <p>{ARTWORK_RIGHTS_COPY.body}</p>
          </ConfirmDialog>
          {uploadNote ? (
            <p role="status" className="font-body text-xs text-flv-muted">
              {uploadNote}
            </p>
          ) : null}
          {v2Tee ? null : (
            <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                addPattern({ patternId: 'stripe' })
              }}
              className={cn(
                'min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent',
                chromeTextClass(),
              )}
            >
              {HOUSE_COPY.stripe}
            </button>
            <button
              type="button"
              onClick={() => {
                addPattern({ patternId: 'check' })
              }}
              className={cn(
                'min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent',
                chromeTextClass(),
              )}
            >
              {HOUSE_COPY.check}
            </button>
            </div>
          )}
          {cloudDesign ? (
            <UploadsTray refreshKey={uploadsSeen} onError={setArtworkError} />
          ) : null}
        </>
      ) : null}
      {showText ? (
        <>
          <div className="flex flex-wrap gap-2">
            {/* The box gets a row of its own; Add and Tap to place share the next. */}
            <label className="flex min-w-0 basis-full items-center gap-2">
              <span className="sr-only">{HOUSE_COPY.type}</span>
              <input
                value={typeDraft}
                onChange={(event) => {
                  setTypeDraft({ typeDraft: event.target.value })
                }}
                onKeyDown={(event) => {
                  // Keyboard placement (#163): the word lands on the active panel.
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing || !typeDraft.trim()) {
                    return
                  }

                  event.preventDefault()
                  addText({ content: typeDraft, face: textFace, scale: textScale })
                }}
                placeholder={HOUSE_COPY.type}
                // Esc here lets go of the word just placed (studio keys); other fields keep their Esc.
                data-type-field
                className="min-h-11 min-w-0 flex-1 border border-flv-line bg-flv-paper px-3 font-body text-sm text-flv-ink"
              />
            </label>
            {/* A plain Add, so placing a word never depends on knowing Enter. */}
            <button
              type="button"
              disabled={!typeDraft.trim()}
              onClick={() => addText({ content: typeDraft, face: textFace, scale: textScale })}
              className={cn(toolButtonClass({ selected: false }), 'flex-1 disabled:opacity-50')}
            >
              {HOUSE_COPY.addText}
            </button>
            <button
              type="button"
              onClick={() => {
                setPaintTool({ paintTool: 'type' })
              }}
              aria-pressed={paintTool === 'type'}
              data-tip={HOUSE_COPY.typeHint}
              className={cn(toolButtonClass({ selected: paintTool === 'type' }), 'flex-1')}
            >
              {HOUSE_COPY.tapToPlace}
            </button>
          </div>
          {/* Each font named in itself (tester, 22 Nov: more fonts to choose from). */}
          <div role="group" aria-label="Font" className="grid grid-cols-2 gap-2">
            {TEXT_FACES.map((face) => {
              const info = TEXT_FACE_CATALOGUE[face]

              return (
                <button
                  key={face}
                  type="button"
                  aria-pressed={textFace === face}
                  onClick={() => {
                    setTextFace({ textFace: face })
                    if (selectedWord) {
                      updateLayer({
                        layerId: selectedWord.id,
                        patch: { face },
                      })
                    }
                  }}
                  style={{ fontFamily: `"${info.family}", ${info.fallback}`, fontWeight: info.weight }}
                  className={cn('min-h-11 border px-2 text-base', {
                    'border-flv-accent text-flv-accent': textFace === face,
                    'border-flv-line text-flv-ink hover:text-flv-accent': textFace !== face,
                  })}
                >
                  {info.label}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {TYPE_SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                aria-pressed={textScale === size.scale}
                onClick={() => {
                  setTextScale({ textScale: size.scale })
                  if (selectedWord) {
                    updateLayer({
                      layerId: selectedWord.id,
                      patch: { scale: size.scale },
                    })
                  }
                }}
                className={cn('min-h-11 flex-1 border', chromeTextClass(), {
                  'border-flv-accent text-flv-accent': textScale === size.scale,
                  'border-flv-line text-flv-muted': textScale !== size.scale,
                })}
              >
                {size.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label={HOUSE_COPY.textColour} className="flex flex-col gap-2">
            <span className={chromeMutedClass()}>{HOUSE_COPY.textColour}</span>
            <div className="flex flex-wrap gap-2">
              {INK_COLORS.map((ink) => {
                const shown = selectedWord?.color ?? textInk
                return (
                  <Swatch
                    key={ink.id}
                    name={`${HOUSE_COPY.textColour}: ${ink.name}`}
                    color={ink.value}
                    selected={shown.toLowerCase() === ink.value.toLowerCase()}
                    data-testid={`text-colour-${ink.id}`}
                    onClick={() => {
                      setTextColor({ textColor: ink.value })
                      if (selectedWord) {
                        updateLayer({ layerId: selectedWord.id, patch: { color: ink.value } })
                      }
                    }}
                  />
                )
              })}
            </div>
          </div>
        </>
      ) : null}
      {uploading ? (
        <p className="font-body text-sm text-flv-muted" role="status">
          {cloudDesign ? 'Uploading your image. It is placed once the upload is checked.' : 'Preparing your image…'}
        </p>
      ) : null}
      {artworkError ? (
        <p className="font-body text-sm text-flv-accent" role="alert">{artworkError}</p>
      ) : null}
    </aside>
  )
}
