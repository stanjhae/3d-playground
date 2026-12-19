import { GripVertical, ImagePlus, Images, Minus, Palette, Plus, Redo2, Shirt, StickyNote, Trash2, Undo2, X } from 'lucide-react'
import {
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'

import { cn } from '../../lib/cn'
import { getAssetSources, useEditorStore } from '../../lib/editor-store'
import { type EarlierUploads, assetReadUrl, listAssets } from '../../lib/flp-api/assets'
import { getMoodBoard, saveMoodBoard } from '../../lib/flp-api/mood-board-client'
import { startUploadDrag } from '../../lib/graphic-drag'
import {
  type BoardHistory,
  EMPTY_MOOD_BOARD,
  MOOD_BOARD,
  type MoodBoardContent,
  type MoodImage,
  type MoodItem,
  addItem,
  addPaletteUnder,
  boardFull,
  bringToFront,
  commit,
  itemHeight,
  itemWidth,
  moodBoardColours,
  newItemId,
  nextSpot,
  parseMoodBoard,
  redo,
  removeItem,
  startHistory,
  undo,
  updateItem,
} from '../../lib/mood-board'
import { extractPalette } from '../../lib/mood-board-palette'
import { useMoodBoard } from '../../lib/mood-board-shared'
import { announce } from '../../lib/studio-announcer'
import { ARTWORK_RIGHTS_COPY, artworkRightsConfirmed, confirmArtworkRights } from '../../lib/artwork-rights'
import { useSessionStore } from '../../lib/auth/session-store'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { isTypingTarget } from '../../lib/studio-keys'
import { chromeMutedClass, chromeTextClass, moodBoardDockClass } from '../../lib/studio-chrome'
import { uploadablePng } from '../../lib/uploadable-png'
import { reuseUpload, uploadForStudio } from '../../lib/uploaded-images'
import { useStudioWide, useTouchFirst } from '../../lib/viewport'
import { ProColour } from './ProColour'

/**
 * The mood board (4 Dec): a design's private inspiration — the designer's
 * own uploads, colour swatches and short notes — laid out freely. Loaded
 * only when opened (a lazy chunk). Beside the garment at lg, so an image
 * can be dragged straight onto the cloth; a full-height sheet on a phone.
 * It saves itself (compare-and-swap on the board's revision) and has its
 * own undo, apart from the design's. Nothing here is ever published.
 */

/** Drawable object URLs of board images, kept for the session. */
const sources = new Map<string, string>()

async function sourceFor({ assetId }: { assetId: string }) {
  const known = sources.get(assetId) ?? getAssetSources()[assetId]

  if (known) {
    sources.set(assetId, known)
    return known
  }

  const ready = await assetReadUrl({ assetId })

  if (!ready.ok) {
    return null
  }

  const drawn = await reuseUpload({ upload: ready.data })

  if (!drawn.ok) {
    return null
  }

  sources.set(assetId, drawn.data.src)
  return drawn.data.src
}

function useImageSource({ assetId }: { assetId: string }) {
  const [src, setSrc] = useState<string | null | undefined>(() => sources.get(assetId))

  useEffect(() => {
    let live = true

    if (assetId && !sources.has(assetId)) {
      void sourceFor({ assetId }).then((found) => {
        if (live) {
          setSrc(found)
        }
      })
    }

    return () => {
      live = false
    }
  }, [assetId])

  return src
}

const clampAspect = (aspect: number) => Math.min(MOOD_BOARD.maxAspect, Math.max(1 / MOOD_BOARD.maxAspect, aspect))

function itemLabel({ item }: { item: MoodItem }) {
  if (item.kind === 'image') {
    return 'Image on the mood board'
  }

  if (item.kind === 'swatch') {
    return `Colour ${item.color}`
  }

  return `Note: ${item.text || 'empty'}`
}

type SaveStatus = 'saved' | 'saving' | 'failed'
type Drag = { id: string; mode: 'move' | 'resize'; pointerId: number; startX: number; startY: number; item: MoodItem; before: MoodBoardContent; moved: boolean }

export default function MoodBoard({ designId }: { designId: string }) {
  const setOpen = useMoodBoard((state) => state.setOpen)
  const setColours = useMoodBoard((state) => state.setColours)
  const lgUp = useStudioWide()
  const titleId = useId()
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [history, setHistory] = useState<BoardHistory>(() => startHistory({ board: EMPTY_MOOD_BOARD }))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [draftColour, setDraftColour] = useState('#c4a15a')
  const [showUploads, setShowUploads] = useState(false)
  const [scale, setScale] = useState(0.4)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const noteRef = useRef<HTMLTextAreaElement | null>(null)
  const drag = useRef<Drag | null>(null)
  const noteBefore = useRef<MoodBoardContent | null>(null)
  const revision = useRef(0)
  const savedContent = useRef<MoodBoardContent>(EMPTY_MOOD_BOARD)
  const latest = useRef<MoodBoardContent>(EMPTY_MOOD_BOARD)
  const saving = useRef(false)
  const retry = useRef<number | undefined>(undefined)
  const present = history.present
  const selected = present.items.find((item) => item.id === selectedId) ?? null
  latest.current = present

  const load = useCallback(async () => {
    setLoadState('loading')
    const result = await getMoodBoard({ designId })

    if (!result.ok) {
      setLoadState('failed')
      return
    }

    const parsed = parseMoodBoard({ value: result.data.content })
    const board = parsed.ok ? parsed.board : EMPTY_MOOD_BOARD
    revision.current = result.data.revision
    savedContent.current = board
    latest.current = board
    setHistory(startHistory({ board }))
    setSelectedId(null)
    setStatus('saved')
    setLoadState('ready')
  }, [designId])

  useEffect(() => {
    void load()
  }, [load])

  // Every colour picker in the studio offers the board's colours, live.
  useEffect(() => {
    if (loadState === 'ready') {
      setColours({ designId, colours: moodBoardColours({ board: present }) })
    }
  }, [designId, loadState, present, setColours])

  const flush = useCallback(async (): Promise<void> => {
    if (saving.current) {
      return
    }

    const content = latest.current

    if (content === savedContent.current) {
      setStatus('saved')
      return
    }

    saving.current = true
    setStatus('saving')
    const result = await saveMoodBoard({ designId, baseRevision: revision.current, content })
    saving.current = false

    if (result.ok) {
      revision.current = result.data.revision
      savedContent.current = content

      if (latest.current !== content) {
        return flush()
      }

      setStatus('saved')
      return
    }

    if (result.code === 'account-changed') {
      return
    }

    if (result.code === 'conflict') {
      setNotice('This board was changed in another window, so the latest version is shown.')
      await load()
      return
    }

    setStatus('failed')
    window.clearTimeout(retry.current)
    retry.current = window.setTimeout(() => void flush(), 5000)
  }, [designId, load])

  // Saves a moment after the last change.
  useEffect(() => {
    if (loadState !== 'ready' || present === savedContent.current) {
      return
    }

    const timer = window.setTimeout(() => void flush(), 700)
    return () => window.clearTimeout(timer)
  }, [flush, loadState, present])

  // Closing saves anything still waiting.
  useEffect(
    () => () => {
      window.clearTimeout(retry.current)
      void flush()
    },
    [flush],
  )

  // The board is drawn at the panel's width.
  useEffect(() => {
    const node = boardRef.current

    if (!node) {
      return
    }

    const observer = new ResizeObserver(() => setScale(node.clientWidth / MOOD_BOARD.width))
    observer.observe(node)
    setScale(node.clientWidth / MOOD_BOARD.width)
    return () => observer.disconnect()
  }, [loadState])

  const ownerId = useSessionStore((state) => state.account?.userId ?? null)
  const [askingRights, setAskingRights] = useState<MoodImage | null>(null)

  function change(next: (board: MoodBoardContent) => MoodBoardContent) {
    setHistory((current) => commit({ history: current, next: next(current.present) }))
  }

  function full(kind: MoodItem['kind']) {
    const reason = boardFull({ board: latest.current, kind })
    setNotice(reason)
    return reason !== null
  }

  async function addImage({ assetId, aspect, src }: { assetId: string; aspect: number; src: string }) {
    if (full('image')) {
      return
    }

    sources.set(assetId, src)
    const id = newItemId()
    const ratio = clampAspect(aspect)
    const w = Math.min(320, MOOD_BOARD.height * ratio * 0.5)
    const spot = nextSpot({ board: latest.current, width: w, height: w / ratio + MOOD_BOARD.swatchSize + 8 })
    change((board) => addItem({ board, item: { id, kind: 'image', assetId, aspect: ratio, x: spot.x, y: spot.y, w } }))
    setSelectedId(id)
    await addColoursFrom({ imageId: id, src })
  }

  async function addColoursFrom({ imageId, src }: { imageId: string; src: string }) {
    const colours = await extractPalette({ src })

    if (colours.length > 0) {
      change((board) => addPaletteUnder({ board, imageId, colours }))
      announce({ message: `Added ${colours.length} colours from the image.` })
    }
  }

  async function uploadFile({ file }: { file: File }) {
    if (full('image')) {
      return
    }

    setBusy('Uploading…')
    setNotice(null)
    const prepared = await uploadablePng({ file })
    const result = prepared.ok ? await uploadForStudio({ file: prepared.file }) : prepared
    setBusy(null)

    if (result.ok) {
      await addImage(result.data)
    } else if (result.code !== 'account-changed') {
      setNotice(`Upload failed: ${result.message}`)
    }
  }

  function addSwatch() {
    if (full('swatch')) {
      return
    }

    const id = newItemId()
    const spot = nextSpot({ board: latest.current, width: MOOD_BOARD.swatchSize, height: MOOD_BOARD.swatchSize })
    change((board) => addItem({ board, item: { id, kind: 'swatch', color: draftColour, x: spot.x, y: spot.y } }))
    setSelectedId(id)
  }

  function addNote() {
    if (full('note')) {
      return
    }

    const id = newItemId()
    const spot = nextSpot({ board: latest.current, width: 240, height: 90 })
    change((board) => addItem({ board, item: { id, kind: 'note', text: 'New note', x: spot.x, y: spot.y, w: 240 } }))
    setSelectedId(id)
    window.setTimeout(() => noteRef.current?.select(), 0)
  }

  function remove() {
    if (!selected) {
      return
    }

    change((board) => removeItem({ board, id: selected.id }))
    setSelectedId(null)
    announce({ message: 'Removed from the mood board. Undo brings it back.' })
  }

  async function placeOnGarment({ item }: { item: MoodImage }) {
    const src = await sourceFor({ assetId: item.assetId })

    if (!src) {
      setNotice('That image couldn’t be loaded. Try again.')
      return
    }

    const editor = useEditorStore.getState()
    const before = editor.selectedLayerId
    editor.addUploadedImage({ assetId: item.assetId, aspect: item.aspect, src })

    if (useEditorStore.getState().selectedLayerId === before) {
      setNotice('This garment can’t take that image right now.')
      return
    }

    announce({ message: 'Placed on the garment.' })

    // On a phone the sheet covers the garment: close it to show the image.
    if (!lgUp) {
      setOpen({ open: false })
    }
  }

  function startDrag({ event, item, mode }: { event: ReactPointerEvent; item: MoodItem; mode: Drag['mode'] }) {
    if (event.button !== 0) {
      return
    }

    event.stopPropagation()
    setSelectedId(item.id)
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    drag.current = {
      id: item.id,
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      item,
      before: latest.current,
      moved: false,
    }
  }

  function moveDrag(event: ReactPointerEvent) {
    const current = drag.current

    if (!current || current.pointerId !== event.pointerId) {
      return
    }

    const dx = (event.clientX - current.startX) / Math.max(scale, 0.05)
    const dy = (event.clientY - current.startY) / Math.max(scale, 0.05)

    if (!current.moved && Math.hypot(dx, dy) * scale < 3) {
      return
    }

    current.moved = true
    const start = current.item
    const patch =
      current.mode === 'move'
        ? { x: start.x + dx, y: start.y + dy }
        : { w: (start.kind === 'swatch' ? MOOD_BOARD.swatchSize : start.w) + dx }
    const base = current.mode === 'move' ? bringToFront({ board: current.before, id: current.id }) : current.before
    // A preview: the step is taken when the pointer lets go.
    setHistory((history) => ({ ...history, present: updateItem({ board: base, id: current.id, patch }) }))
  }

  function endDrag(event: ReactPointerEvent) {
    const current = drag.current

    if (!current || current.pointerId !== event.pointerId) {
      return
    }

    drag.current = null

    if (current.moved) {
      setHistory((history) => commit({ history, next: history.present, before: current.before }))
    }
  }

  function nudge({ dx, dy }: { dx: number; dy: number }) {
    if (selected) {
      change((board) => updateItem({ board, id: selected.id, patch: { x: selected.x + dx, y: selected.y + dy } }))
    }
  }

  function resizeBy({ factor }: { factor: number }) {
    if (selected && selected.kind !== 'swatch') {
      change((board) => updateItem({ board, id: selected.id, patch: { w: selected.w * factor } }))
    }
  }

  function onKeyDown(event: ReactKeyboardEvent) {
    const typing = isTypingTarget({ target: event.target })
    const mod = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()

    if (event.key === 'Escape') {
      event.stopPropagation()
      event.preventDefault()

      if (selectedId && !typing) {
        setSelectedId(null)
      } else if (!typing) {
        setOpen({ open: false })
      } else {
        ;(event.target as HTMLElement).blur()
      }

      return
    }

    if (typing) {
      // The note's own keys; never the studio's shortcuts.
      event.stopPropagation()
      return
    }

    if (mod && (key === 'z' || key === 'y')) {
      event.preventDefault()
      event.stopPropagation()
      setHistory((current) => (key === 'y' || event.shiftKey ? redo({ history: current }) : undo({ history: current })))
      return
    }

    if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
      event.preventDefault()
      event.stopPropagation()
      remove()
      return
    }

    const step = event.shiftKey ? 50 : 10
    const arrows: Record<string, { dx: number; dy: number }> = {
      ArrowLeft: { dx: -step, dy: 0 },
      ArrowRight: { dx: step, dy: 0 },
      ArrowUp: { dx: 0, dy: -step },
      ArrowDown: { dx: 0, dy: step },
    }

    if (arrows[event.key] && selected && !mod) {
      event.preventDefault()
      event.stopPropagation()
      nudge(arrows[event.key]!)
      return
    }

    // Keys the studio would act on stay with the board while it has focus.
    if (mod || event.key === 'Delete' || event.key === 'Backspace' || arrows[event.key]) {
      event.stopPropagation()
    }
  }

  function onDragOver(event: ReactDragEvent) {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
  }

  function onDrop(event: ReactDragEvent) {
    const file = event.dataTransfer.files?.[0]

    if (file) {
      event.preventDefault()
      void uploadFile({ file })
    }
  }

  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0
  const buttonClass = cn(
    'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-50',
    chromeTextClass(),
  )
  const iconButton =
    'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-flv-muted hover:text-flv-accent disabled:opacity-40'

  return (
    <section
      role="dialog"
      aria-modal={false}
      aria-labelledby={titleId}
      data-testid="mood-board"
      onKeyDown={onKeyDown}
      className={cn(
        'pointer-events-auto flex flex-col overflow-hidden bg-white text-flv-ink',
        moodBoardDockClass({ lgUp }),
      )}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-flv-line px-3 py-1.5">
        <h2 id={titleId} className="font-display text-lg whitespace-nowrap">
          Mood board
        </h2>
        <span role="status" className={cn(chromeMutedClass(), 'ml-2')} data-testid="mood-board-status">
          {loadState === 'ready'
            ? status === 'saving'
              ? 'Saving…'
              : status === 'failed'
                ? 'Not saved yet. Trying again…'
                : 'Saved · only you can see this'
            : null}
        </span>
        <span className="ml-auto" />
        <button
          type="button"
          aria-label="Undo on the board"
          data-tip="Undo"
          disabled={!canUndo}
          onClick={() => setHistory((current) => undo({ history: current }))}
          className={iconButton}
        >
          <Undo2 aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Redo on the board"
          data-tip="Redo"
          disabled={!canRedo}
          onClick={() => setHistory((current) => redo({ history: current }))}
          className={iconButton}
        >
          <Redo2 aria-hidden className="size-4" />
        </button>
        <button type="button" aria-label="Close mood board" onClick={() => setOpen({ open: false })} className={iconButton}>
          <X aria-hidden className="size-5" />
        </button>
      </header>

      {loadState === 'loading' ? <p className={cn(chromeMutedClass(), 'p-4')}>Opening your mood board…</p> : null}
      {loadState === 'failed' ? (
        <p className={cn(chromeMutedClass(), 'flex items-center gap-2 p-4')}>
          Couldn’t open your mood board.
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : null}

      {loadState === 'ready' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <div className="flex flex-col gap-2 p-3">
            <p className={chromeMutedClass()}>
              Collect images, colours and notes for this design. Only you see the board; it is never published.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,.svg"
                className="hidden"
                data-testid="mood-board-file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''

                  if (file) {
                    void uploadFile({ file })
                  }
                }}
              />
              <button type="button" disabled={busy !== null} onClick={() => fileRef.current?.click()} className={buttonClass}>
                <ImagePlus aria-hidden className="size-4" />
                {busy ?? 'Add image'}
              </button>
              <button
                type="button"
                aria-expanded={showUploads}
                onClick={() => setShowUploads((value) => !value)}
                className={buttonClass}
              >
                <Images aria-hidden className="size-4" />
                Your uploads
              </button>
              <button type="button" onClick={addNote} className={buttonClass}>
                <StickyNote aria-hidden className="size-4" />
                Add note
              </button>
            </div>
            {showUploads ? (
              <BoardUploads
                onPick={async (upload) => {
                  setBusy('Adding…')
                  const drawn = await reuseUpload({ upload })
                  setBusy(null)

                  if (drawn.ok) {
                    await addImage(drawn.data)
                  } else if (drawn.code !== 'account-changed') {
                    setNotice(`Couldn’t add that upload: ${drawn.message}`)
                  }
                }}
              />
            ) : null}
            <details className="rounded-lg border border-flv-line px-3 py-2">
              <summary className={cn(chromeTextClass(), 'flex min-h-9 cursor-pointer items-center gap-1.5')}>
                <Palette aria-hidden className="size-4" />
                Add a colour
              </summary>
              <div className="flex flex-col gap-2 pt-2">
                <ProColour label="Board colour" value={draftColour} onChange={({ color }) => setDraftColour(color)} />
                <button type="button" onClick={addSwatch} className={buttonClass}>
                  <Plus aria-hidden className="size-4" />
                  Add colour to board
                </button>
              </div>
            </details>
            {notice ? (
              <p role="alert" className="font-body text-sm text-flv-accent">
                {notice}
              </p>
            ) : null}
            {/* A board image going onto the garment is an upload like any other: the rights question first (audit, 11 Dec). */}
            <ConfirmDialog
              open={askingRights !== null}
              title={ARTWORK_RIGHTS_COPY.title}
              confirmLabel={ARTWORK_RIGHTS_COPY.confirm}
              cancelLabel={ARTWORK_RIGHTS_COPY.cancel}
              tone="plain"
              onConfirm={() => {
                const item = askingRights
                confirmArtworkRights({ ownerId })
                setAskingRights(null)

                if (item) {
                  void placeOnGarment({ item })
                }
              }}
              onCancel={() => setAskingRights(null)}
            >
              <p>{ARTWORK_RIGHTS_COPY.body}</p>
            </ConfirmDialog>
            {selected ? (
              <SelectedTools
                key={selected.id}
                item={selected}
                noteRef={noteRef}
                buttonClass={buttonClass}
                onPlace={(item) => {
                  if (artworkRightsConfirmed({ ownerId })) {
                    void placeOnGarment({ item })
                  } else {
                    setAskingRights(item)
                  }
                }}
                onColours={async (item) => {
                  const src = await sourceFor({ assetId: item.assetId })

                  if (src) {
                    await addColoursFrom({ imageId: item.id, src })
                  }
                }}
                onResize={(factor) => resizeBy({ factor })}
                onRemove={remove}
                onNoteFocus={() => {
                  noteBefore.current = latest.current
                }}
                onNoteInput={(text) => {
                  const id = selected.id
                  setHistory((current) => ({ ...current, present: updateItem({ board: current.present, id, patch: { text } }) }))
                }}
                onNoteBlur={() => {
                  const before = noteBefore.current
                  noteBefore.current = null

                  if (before) {
                    setHistory((current) => commit({ history: current, next: current.present, before }))
                  }
                }}
              />
            ) : (
              <p className={chromeMutedClass()}>
                {present.items.length === 0
                  ? 'Your board is empty. Add an image and its colours are picked out for you.'
                  : 'Drag things to arrange them. Select one to resize it, place it on the garment or remove it.'}
              </p>
            )}
          </div>
          <div className="px-3 pb-3">
            <div
              ref={boardRef}
              role="group"
              aria-label="Board"
              data-testid="mood-board-canvas"
              onDragOver={onDragOver}
              onDrop={onDrop}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                  setSelectedId(null)
                }
              }}
              className="relative w-full overflow-hidden rounded-xl border border-flv-line bg-flv-paper"
              style={{ aspectRatio: `${MOOD_BOARD.width} / ${MOOD_BOARD.height}` }}
            >
              {present.items.map((item) => (
                <BoardItem
                  key={item.id}
                  item={item}
                  scale={scale}
                  selected={item.id === selectedId}
                  onSelect={() => setSelectedId(item.id)}
                  onPointerDown={(event, mode) => startDrag({ event, item, mode })}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

function BoardItem({
  item,
  scale,
  selected,
  onSelect,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  item: MoodItem
  scale: number
  selected: boolean
  onSelect: () => void
  onPointerDown: (event: ReactPointerEvent, mode: Drag['mode']) => void
  onPointerMove: (event: ReactPointerEvent) => void
  onPointerUp: (event: ReactPointerEvent) => void
}) {
  const width = itemWidth({ item }) * scale
  const height = itemHeight({ item }) * scale

  return (
    <div
      className="absolute"
      style={{ left: item.x * scale, top: item.y * scale, width, height }}
      data-board-item={item.kind}
    >
      <button
        type="button"
        aria-label={itemLabel({ item })}
        aria-pressed={selected}
        onClick={onSelect}
        onPointerDown={(event) => onPointerDown(event, 'move')}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={cn('block size-full cursor-grab touch-none overflow-hidden text-left outline-offset-2 active:cursor-grabbing', {
          'outline-2 outline-flv-accent': selected,
          'shadow-[0_2px_8px_rgb(0_0_0/0.12)]': !selected,
        })}
      >
        {item.kind === 'image' ? <BoardImage assetId={item.assetId} /> : null}
        {item.kind === 'swatch' ? (
          <span className="flex size-full flex-col">
            <span className="flex-1" style={{ backgroundColor: item.color }} />
            <span
              className="bg-white px-1 font-mono text-flv-ink"
              style={{ fontSize: Math.max(8, 13 * scale), lineHeight: 1.6 }}
            >
              {item.color}
            </span>
          </span>
        ) : null}
        {item.kind === 'note' ? (
          <span
            data-light-surface
            className="block size-full bg-[#fbf3d5] font-body whitespace-pre-wrap text-flv-ink"
            style={{ fontSize: Math.max(9, 18 * scale), padding: 12 * scale, lineHeight: 1.4 }}
          >
            {item.text}
          </span>
        ) : null}
      </button>
      {selected && item.kind !== 'swatch' ? (
        <span
          aria-hidden
          data-testid="mood-board-resize"
          onPointerDown={(event) => onPointerDown(event, 'resize')}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="absolute -right-2 -bottom-2 size-5 cursor-nwse-resize touch-none rounded-full border-2 border-white bg-flv-accent"
        />
      ) : null}
    </div>
  )
}

function BoardImage({ assetId }: { assetId: string }) {
  const src = useImageSource({ assetId })

  return src ? (
    <img src={src} alt="" draggable={false} className="pointer-events-none size-full object-cover" />
  ) : (
    <span className={cn(chromeMutedClass(), 'grid size-full place-items-center bg-flv-soft')}>
      {src === null ? 'Image unavailable' : 'Loading…'}
    </span>
  )
}

function SelectedTools({
  item,
  noteRef,
  buttonClass,
  onPlace,
  onColours,
  onResize,
  onRemove,
  onNoteFocus,
  onNoteInput,
  onNoteBlur,
}: {
  item: MoodItem
  noteRef: RefObject<HTMLTextAreaElement | null>
  buttonClass: string
  onPlace: (item: MoodImage) => void
  onColours: (item: MoodImage) => void
  onResize: (factor: number) => void
  onRemove: () => void
  onNoteFocus: () => void
  onNoteInput: (text: string) => void
  onNoteBlur: () => void
}) {
  const src = useImageSource({ assetId: item.kind === 'image' ? item.assetId : '' })
  // A finger places with the button: dragging onto the garment is a mouse extra (client clip 4).
  const touch = useTouchFirst()

  return (
    <div role="group" aria-label="Selected on the board" className="flex flex-col gap-2 rounded-lg bg-flv-soft p-2">
      {item.kind === 'note' ? (
        <label className="flex flex-col gap-1">
          <span className={chromeMutedClass()}>Note text</span>
          <textarea
            ref={noteRef}
            value={item.text}
            maxLength={MOOD_BOARD.maxNoteChars}
            rows={3}
            onFocus={onNoteFocus}
            onChange={(event) => onNoteInput(event.target.value)}
            onBlur={onNoteBlur}
            className="w-full border border-flv-line bg-white p-2 font-body text-sm"
          />
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {item.kind === 'image' ? (
          <>
            <button type="button" onClick={() => onPlace(item)} className={buttonClass}>
              <Shirt aria-hidden className="size-4" />
              Place on garment
            </button>
            {src && !touch ? (
              <span
                draggable
                role="img"
                aria-label="Drag onto the garment"
                data-tip="Drag onto the garment"
                data-testid="mood-board-drag"
                onDragStart={(event) => {
                  startUploadDrag({ dataTransfer: event.dataTransfer, upload: { assetId: item.assetId, aspect: item.aspect, src } })
                }}
                className={cn(buttonClass, 'cursor-grab')}
              >
                <GripVertical aria-hidden className="size-4" />
                Drag
              </span>
            ) : null}
            <button type="button" onClick={() => onColours(item)} className={buttonClass}>
              <Palette aria-hidden className="size-4" />
              Get colours
            </button>
          </>
        ) : null}
        {item.kind !== 'swatch' ? (
          <>
            <button type="button" aria-label="Make bigger" onClick={() => onResize(1.15)} className={buttonClass}>
              <Plus aria-hidden className="size-4" />
            </button>
            <button type="button" aria-label="Make smaller" onClick={() => onResize(1 / 1.15)} className={buttonClass}>
              <Minus aria-hidden className="size-4" />
            </button>
          </>
        ) : (
          <span className={cn(chromeTextClass(), 'inline-flex min-h-11 items-center font-mono')}>{item.color}</span>
        )}
        <button type="button" onClick={onRemove} className={buttonClass}>
          <Trash2 aria-hidden className="size-4" />
          Remove
        </button>
      </div>
    </div>
  )
}

type Upload = EarlierUploads['items'][number]

/** The account's earlier uploads, to pin without uploading again. */
function BoardUploads({ onPick }: { onPick: (upload: Upload) => Promise<void> }) {
  const [uploads, setUploads] = useState<Upload[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true

    void listAssets({ limit: 24 }).then((result) => {
      if (!live) {
        return
      }

      if (result.ok) {
        setUploads(result.data.items)
      } else {
        setFailed(true)
      }
    })

    return () => {
      live = false
    }
  }, [])

  if (failed) {
    return <p className={chromeMutedClass()}>Couldn’t load your uploads.</p>
  }

  if (!uploads) {
    return <p className={chromeMutedClass()}>Loading your uploads…</p>
  }

  if (uploads.length === 0) {
    return <p className={chromeMutedClass()}>No uploads yet. Add an image to start.</p>
  }

  return (
    <ul aria-label="Your uploads for the board" className="grid grid-cols-5 gap-1.5">
      {uploads.map((upload) => (
        <li key={upload.assetId}>
          <button
            type="button"
            aria-label={`Add upload ${upload.width} × ${upload.height} to the board`}
            onClick={() => void onPick(upload)}
            className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-md border border-flv-line bg-flv-paper p-1 hover:border-flv-accent"
          >
            <img src={upload.readUrl} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
          </button>
        </li>
      ))}
    </ul>
  )
}
