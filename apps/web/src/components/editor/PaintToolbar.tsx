import { useId, useRef, useState } from 'react'

import { textInkFor } from '../../lib/cloth-color'
import { Brush, Eraser, ImagePlus, PaintBucket, Pointer, Rotate3d, Trash2 } from 'lucide-react'

import { cn } from '../../lib/cn'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { useEditorStore, type CameraPreset } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import { garmentPanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { TEXT_FACES } from '../../lib/design-document'
import { selectedTextLayer } from '../../lib/layer-hit'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'
import { TYPE_SIZES } from '../../lib/paint-colors'
import {
  choiceClass,
  chromeMutedClass,
  chromeTextClass,
  panelTitleClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { placeUpload } from '../../lib/place-upload'
import {
  UPLOAD_ACCEPT,
} from '../../lib/prepare-upload'
import { UploadsTray } from './UploadsTray'
import { cameraBarPresets } from './CameraPresetBar'
import { placeTextPrompt } from '../../lib/surface-gesture'
import { useTouchFirst } from '../../lib/viewport'
import { usePlaceMiss } from '../../lib/place-miss'
import { ImportNotice } from './ImportNotice'
import { LimitMeter } from './LimitMeter'
import { ColourChoice } from './ColourChoice'
import { ColourSummary, OptionGroup } from '../ui/OptionGroup'
import { Button, buttonClass } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { useSessionStore } from '../../lib/auth/session-store'
import { ARTWORK_RIGHTS_COPY, artworkRightsConfirmed, confirmArtworkRights } from '../../lib/artwork-rights'
import { track } from '../../lib/assumption-events'
import { ToolEmptyState, ToolIntro } from './StudioGuide'
import { TextStyleRow, textStyleSummary } from './TextStyleRow'
import { TEXT_MAX_LINES, oneLineText, textStyleOf } from '../../lib/text-style'

/** Typed text kept to the lines a word may have. */
function limitLines(value: string) {
  return value.split('\n').slice(0, TEXT_MAX_LINES).join('\n')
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
  const panelLabel =
    garmentPanels({ garmentId }).find((panel) => panel.id === paintPanel)?.label ?? HOUSE_COPY.front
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
  const textStyle = useEditorStore((state) => state.textStyle)
  const setTextStyle = useEditorStore((state) => state.setTextStyle)
  const setTypeDraft = useEditorStore((state) => state.setTypeDraft)
  const addText = useEditorStore((state) => state.addText)
  const updateLayer = useEditorStore((state) => state.updateLayer)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const touch = useTouchFirst()
  const placeMiss = usePlaceMiss((state) => state.miss)
  // What Add text just did, said as graphics say it (client clip 3: the box
  // cleared and nothing said the word went on). Shown while it stays picked.
  const [addedWord, setAddedWord] = useState<{ layerId: string; message: string } | null>(null)
  const addedWordStillSelected = useEditorStore((state) => addedWord !== null && state.selectedLayerId === addedWord.layerId)

  function addWord() {
    const word = typeDraft.trim()

    if (!word) {
      return
    }

    addText({ content: typeDraft, face: textFace, scale: textScale })
    const state = useEditorStore.getState()
    const layer = state.document.layers.find((entry) => entry.id === state.selectedLayerId)
    const panel = layer && 'panel' in layer ? layer.panel : state.paintPanel
    const side = garmentPanels({ garmentId: state.garmentId }).find((entry) => entry.id === panel)?.label ?? HOUSE_COPY.front
    setAddedWord(
      state.selectedLayerId
        ? { layerId: state.selectedLayerId, message: `${word} added to the ${side.toLowerCase()}. Drag it on the garment to move it.` }
        : null,
    )
    // Turn the 3D garment to where the word went, so it is seen going on.
    const views = cameraBarPresets({ garmentId: state.garmentId }).map((preset) => preset.id as string)
    const facing = state.cameraPreset === panel || (panel === 'front' && state.cameraPreset === 'threeQuarter')

    if (!facing && views.includes(panel)) {
      state.setCameraPreset({ cameraPreset: panel as CameraPreset })
    }
  }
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

  /** A picked or dropped image, by the studio's one upload path (`placeUpload`). */
  async function placeFile({ file }: { file: File }) {
    setArtworkError(null)
    setUploadNote(null)
    setUploading(true)

    try {
      const placed = await placeUpload({ file })

      if (placed.ok) {
        setUploadNote(placed.note)
        setUploadsSeen((count) => count + 1)
      } else if (placed.message) {
        setArtworkError(placed.message)
      }
    } finally {
      setUploading(false)
    }
  }
  const selectedWord = selectedTextLayer({
    document: documentState,
    selectedLayerId,
  })
  const shownFace = selectedWord?.face ?? textFace
  // The picked word's style, or the one the next word takes.
  const shownStyle = selectedWord ? textStyleOf(selectedWord) : textStyle
  const brushSummary =
    rotateView ? HOUSE_COPY.rotateView : paintTool === 'eraser' ? HOUSE_COPY.erase : paintTool === 'fill' ? FLV_COPY.fillTool : HOUSE_COPY.brush
  const showInk = tools === 'all' || tools === 'ink'
  const showText = tools === 'all' || tools === 'text'
  const showUpload = tools === 'all' || tools === 'upload'

  return (
    <aside className={railFrameClass()}>
      <ImportNotice />
      <LimitMeter />
      {showInk ? (
        <>
          <h2 className={panelTitleClass()}>Draw</h2>
          <ToolIntro tool="draw" />
          <ToolEmptyState tool="draw" />
          <OptionGroup id="draw.brush" title="Brush" summary={brushSummary} defaultOpen divider={false}>
          {/* One segmented bar of icons; each names itself on hover, by keyboard and to screen readers. */}
          <div role="toolbar" aria-label="Brush tools" className="flex items-center gap-1 rounded-xl border border-flv-field-line/70 bg-flv-line/40 p-1">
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
                  className={cn('flex min-h-11 flex-1 items-center justify-center rounded-lg transition-colors', {
                    'bg-flv-accent text-white': tool.on,
                    'text-flv-ink hover:bg-flv-soft': !tool.on,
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
              className="flex min-h-11 flex-1 items-center justify-center rounded-lg text-flv-ink transition-colors hover:bg-flv-soft hover:text-flv-accent"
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
                className={choiceClass({ selected: false })}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  clearInk({ panel: paintPanel })
                  setConfirmingClear(false)
                }}
                className={choiceClass({ selected: true })}
              >
                Clear {panelLabel.toLowerCase()}
              </button>
            </div>
          ) : null}
          </OptionGroup>
          <OptionGroup id="draw.colour" title="Colour" summary={<ColourSummary color={paintColor} />}>
          <ColourChoice
            label="Brush colour"
            value={paintColor}
            onChange={({ color }) => {
              setPaintColor({ paintColor: color })
              setPaintTool({ paintTool: 'brush' })
            }}
          />
          </OptionGroup>
          <OptionGroup
            id="draw.size"
            title="Size and edge"
            summary={`${Math.round(paintWidth * 1000)} · ${Math.round(paintOpacity * 100)}%`}
          >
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
              // Heard as the number shown beside it, not the raw 0.024 (audit, 11 Dec).
              aria-valuetext={String(Math.round(paintWidth * 1000))}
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
              aria-valuetext={`${Math.round(paintOpacity * 100)}%`}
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
              aria-valuetext={`${Math.round((1 - paintHardness) * 100)}%`}
              onChange={(event) => {
                setPaintHardness({
                  paintHardness: Math.round((1 - Number.parseFloat(event.target.value)) * 100) / 100,
                })
              }}
              className="w-full accent-flv-accent"
            />
          </label>
          </OptionGroup>
        </>
      ) : null}
      {showUpload ? (
        <>
          <h2 className={panelTitleClass()}>Upload</h2>
          <ToolIntro tool="upload" />
          <ToolEmptyState tool="upload" />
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
            tone="plain"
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
              className={choiceClass({ selected: false })}
            >
              {HOUSE_COPY.stripe}
            </button>
            <button
              type="button"
              onClick={() => {
                addPattern({ patternId: 'check' })
              }}
              className={choiceClass({ selected: false })}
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
          <h2 className={panelTitleClass()}>Text</h2>
          <ToolIntro tool="text" />
          <ToolEmptyState tool="text" />
          <OptionGroup id="text.word" title="Your text" defaultOpen divider={false}>
          <div className="flex flex-wrap gap-2">
            {/* The box gets a row of its own; Add and Tap to place share the next. */}
            <label className="flex min-w-0 basis-full items-center gap-2">
              <span className="sr-only">{HOUSE_COPY.type}</span>
              <textarea
                value={typeDraft}
                // One row until Shift + Enter breaks a line; grows to four.
                rows={Math.min(TEXT_MAX_LINES, typeDraft.split('\n').length)}
                onChange={(event) => {
                  setTypeDraft({ typeDraft: limitLines(event.target.value) })
                }}
                onKeyDown={(event) => {
                  // Shift + Enter starts a new line (client mockups, 11 Dec: aligned lines);
                  // on a phone, whose keyboard has no Shift + Enter, Return does and Add places it.
                  if (event.key !== 'Enter' || event.shiftKey || touch || event.nativeEvent.isComposing) {
                    return
                  }

                  // Keyboard placement (#163): the word lands on the active panel.
                  event.preventDefault()

                  if (typeDraft.trim()) {
                    addWord()
                  }
                }}
                placeholder={HOUSE_COPY.type}
                aria-description={touch ? 'Return starts a new line' : 'Shift + Enter starts a new line'}
                // Esc here lets go of the word just placed (studio keys); other fields keep their Esc.
                data-type-field
                className="min-h-11 min-w-0 flex-1 resize-none border border-flv-line bg-flv-paper px-3 py-2.5 font-body text-sm leading-5 text-flv-ink"
              />
            </label>
            {/* A plain Add, so placing a word never depends on knowing Enter: the main action (client photo 9). */}
            <button
              type="button"
              disabled={!typeDraft.trim()}
              onClick={addWord}
              className={cn(buttonClass({ variant: 'primary' }), 'flex-1 rounded-lg')}
            >
              {HOUSE_COPY.addText}
            </button>
            <button
              type="button"
              onClick={() => {
                setPaintTool({ paintTool: paintTool === 'type' ? 'brush' : 'type' })
              }}
              aria-pressed={paintTool === 'type'}
              className={cn(
                'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border-2 px-3 font-body text-sm font-medium',
                paintTool === 'type' ? 'border-flv-accent bg-flv-soft text-flv-accent' : 'border-flv-ink bg-white text-flv-ink hover:border-flv-accent hover:text-flv-accent',
              )}
            >
              <Pointer aria-hidden className="size-4" />
              {HOUSE_COPY.tapToPlace}
            </button>
          </div>
          </OptionGroup>
          {paintTool === 'type' ? (
            // While armed, say plainly what to do next, on the page and to a reader.
            <p
              role="status"
              data-place-prompt
              className="border-l-4 border-flv-accent bg-flv-soft px-3 py-2 font-body text-sm font-medium text-flv-ink"
            >
              {placeTextPrompt({ touch, hasWord: Boolean(typeDraft.trim()), miss: placeMiss })}
            </p>
          ) : null}
          {addedWord && addedWordStillSelected ? (
            <p role="status" data-text-added className={cn(chromeTextClass(), 'text-flv-ink')}>
              {addedWord.message}
            </p>
          ) : null}
          {/* Each font named in itself (tester, 22 Nov: more fonts to choose from), not a plain dropdown. */}
          <OptionGroup id="text.font" title="Font" summary={<FontSummary face={shownFace} />}>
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
                  className={cn(choiceClass({ selected: textFace === face, padded: false }), 'px-2 text-base')}
                >
                  {info.label}
                </button>
              )
            })}
          </div>
          </OptionGroup>
          <OptionGroup id="text.style" title="Style" summary={textStyleSummary({ style: shownStyle, face: shownFace })} defaultOpen>
            <TextStyleRow
              name={selectedWord ? oneLineText(selectedWord.content) : 'the next word'}
              style={shownStyle}
              face={shownFace}
              multiLine={(selectedWord?.content ?? typeDraft).includes('\n')}
              disabled={Boolean(selectedWord?.locked)}
              onChange={({ patch }) => {
                setTextStyle({ patch })
                if (selectedWord) {
                  updateLayer({ layerId: selectedWord.id, patch })
                }
              }}
            />
          </OptionGroup>
          <OptionGroup id="text.size" title="Size" summary={TYPE_SIZES.find((size) => size.scale === textScale)?.label ?? 'Your own'}>
          <div role="group" aria-label="Text size" className="flex flex-wrap gap-2">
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
                className={cn(choiceClass({ selected: textScale === size.scale, padded: false }), 'flex-1 px-1')}
              >
                {size.label}
              </button>
            ))}
          </div>
          </OptionGroup>
          <OptionGroup id="text.colour" title="Colour" summary={<ColourSummary color={selectedWord?.color ?? textInk} />}>
          <ColourChoice
            label={HOUSE_COPY.textColour}
            value={selectedWord?.color ?? textInk}
            presetName={({ preset }) => `${HOUSE_COPY.textColour}: ${preset.name}`}
            presetTestId={({ preset }) => `text-colour-${preset.id}`}
            onChange={({ color }) => {
              setTextColor({ textColor: color })
              if (selectedWord) {
                updateLayer({ layerId: selectedWord.id, patch: { color } })
              }
            }}
          />
          </OptionGroup>
          {selectedWord ? (
            <p className={chromeMutedClass()}>Arc, letter spacing and outline are under Text shape, with the word picked.</p>
          ) : null}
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

/** The font in use, named in itself, for a closed Font group. */
function FontSummary({ face }: { face: (typeof TEXT_FACES)[number] }) {
  const info = TEXT_FACE_CATALOGUE[face]
  return (
    <span className="text-flv-ink" style={{ fontFamily: `"${info.family}", ${info.fallback}`, fontWeight: info.weight }}>
      {info.label}
    </span>
  )
}
