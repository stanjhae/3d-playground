/**
 * Mood boards (4 Dec): a designer's private inspiration for one design —
 * their own uploaded images, colour swatches and short notes, laid out
 * freely on a board. The board is stored apart from the canonical document
 * (`design_mood_boards`, see docs/data-model.md), so it is never published
 * or remixed. Shared by the API (which checks a board before saving it) and
 * the studio's board panel, so it imports nothing.
 *
 * Board space is a fixed `MOOD_BOARD.width × MOOD_BOARD.height` page; the
 * panel scales it to fit. `x`, `y` are an item's top-left corner.
 */

export const MOOD_BOARD = {
  width: 1000,
  height: 1250,
  maxItems: 80,
  maxImages: 24,
  maxNoteChars: 280,
  swatchSize: 80,
  minImageWidth: 80,
  minNoteWidth: 160,
  maxNoteWidth: 600,
  maxAspect: 20,
  /** Undo steps kept while the board is open. */
  historyLimit: 50,
} as const

export type MoodImage = { id: string; kind: 'image'; assetId: string; aspect: number; x: number; y: number; w: number }
export type MoodSwatch = { id: string; kind: 'swatch'; color: string; x: number; y: number }
export type MoodNote = { id: string; kind: 'note'; text: string; x: number; y: number; w: number }
export type MoodItem = MoodImage | MoodSwatch | MoodNote
export type MoodBoardContent = { items: MoodItem[] }

export const EMPTY_MOOD_BOARD: MoodBoardContent = { items: [] }

const ITEM_ID = /^[A-Za-z0-9_-]{1,40}$/
const ASSET_ID = /^asset_[A-Za-z0-9_-]{8,64}$/
const HEX = /^#[0-9a-f]{6}$/
const ROUND = 10

const round = (value: number) => Math.round(value * ROUND) / ROUND

export type MoodBoardIssue = { path: string; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** The height an item takes on the board. */
export function itemHeight({ item }: { item: MoodItem }) {
  if (item.kind === 'image') {
    return item.w / item.aspect
  }

  if (item.kind === 'swatch') {
    return MOOD_BOARD.swatchSize
  }

  // A note grows with its text: about 40 characters a line at 200 wide.
  const perLine = Math.max(12, Math.floor(item.w / 11))
  const lines = item.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0)
  return 36 + lines * 26
}

export function itemWidth({ item }: { item: MoodItem }) {
  return item.kind === 'swatch' ? MOOD_BOARD.swatchSize : item.w
}

function maxImageWidth({ aspect }: { aspect: number }) {
  // Fits the board both ways.
  return Math.min(MOOD_BOARD.width, MOOD_BOARD.height * aspect)
}

/** Keeps an item's size in range and the whole item on the board. */
export function clampItem<T extends MoodItem>({ item }: { item: T }): T {
  let next: MoodItem = item

  if (next.kind === 'image') {
    const limit = maxImageWidth({ aspect: next.aspect })
    next = { ...next, w: round(Math.min(limit, Math.max(Math.min(MOOD_BOARD.minImageWidth, limit), next.w))) }
  } else if (next.kind === 'note') {
    next = { ...next, w: round(Math.min(MOOD_BOARD.maxNoteWidth, Math.max(MOOD_BOARD.minNoteWidth, next.w))) }
  }

  const width = itemWidth({ item: next })
  const height = itemHeight({ item: next })
  return {
    ...next,
    x: round(Math.min(Math.max(0, MOOD_BOARD.width - width), Math.max(0, next.x))),
    y: round(Math.min(Math.max(0, MOOD_BOARD.height - height), Math.max(0, next.y))),
  } as T
}

/**
 * Checks a board sent to the API (or read back) strictly: known item kinds
 * and fields only, unique ids, sizes and places on the board, at most
 * `maxItems` items and `maxImages` images. Hex colours are lower case.
 */
export function parseMoodBoard({ value }: { value: unknown }):
  | { ok: true; board: MoodBoardContent }
  | { ok: false; issues: MoodBoardIssue[] } {
  const issues: MoodBoardIssue[] = []

  if (!isRecord(value) || !Array.isArray(value.items) || Object.keys(value).some((key) => key !== 'items')) {
    return { ok: false, issues: [{ path: '$', message: 'a board is { items: [...] }' }] }
  }

  if (value.items.length > MOOD_BOARD.maxItems) {
    return { ok: false, issues: [{ path: '$.items', message: `at most ${MOOD_BOARD.maxItems} items` }] }
  }

  const ids = new Set<string>()
  const items: MoodItem[] = []
  let images = 0

  value.items.forEach((raw, index) => {
    const path = `$.items[${index}]`

    if (!isRecord(raw) || typeof raw.id !== 'string' || !ITEM_ID.test(raw.id) || ids.has(raw.id)) {
      issues.push({ path, message: 'each item needs its own id' })
      return
    }

    ids.add(raw.id)

    if (!finite(raw.x) || !finite(raw.y) || raw.x < 0 || raw.y < 0 || raw.x > MOOD_BOARD.width || raw.y > MOOD_BOARD.height) {
      issues.push({ path, message: 'an item must sit on the board' })
      return
    }

    const allowed = (keys: string[]) => Object.keys(raw).every((key) => keys.includes(key))

    if (raw.kind === 'image') {
      images += 1

      if (
        !allowed(['id', 'kind', 'assetId', 'aspect', 'x', 'y', 'w']) ||
        typeof raw.assetId !== 'string' ||
        !ASSET_ID.test(raw.assetId) ||
        raw.assetId.startsWith('asset_lib_') ||
        !finite(raw.aspect) ||
        raw.aspect < 1 / MOOD_BOARD.maxAspect ||
        raw.aspect > MOOD_BOARD.maxAspect ||
        !finite(raw.w) ||
        raw.w < 1 ||
        raw.w > MOOD_BOARD.width
      ) {
        issues.push({ path, message: 'not a valid image' })
        return
      }

      items.push({ id: raw.id, kind: 'image', assetId: raw.assetId, aspect: raw.aspect, x: raw.x, y: raw.y, w: raw.w })
      return
    }

    if (raw.kind === 'swatch') {
      if (!allowed(['id', 'kind', 'color', 'x', 'y']) || typeof raw.color !== 'string' || !HEX.test(raw.color)) {
        issues.push({ path, message: 'not a valid colour' })
        return
      }

      items.push({ id: raw.id, kind: 'swatch', color: raw.color, x: raw.x, y: raw.y })
      return
    }

    if (raw.kind === 'note') {
      if (
        !allowed(['id', 'kind', 'text', 'x', 'y', 'w']) ||
        typeof raw.text !== 'string' ||
        [...raw.text].length > MOOD_BOARD.maxNoteChars ||
        !finite(raw.w) ||
        raw.w < MOOD_BOARD.minNoteWidth ||
        raw.w > MOOD_BOARD.maxNoteWidth
      ) {
        issues.push({ path, message: `a note is at most ${MOOD_BOARD.maxNoteChars} characters` })
        return
      }

      items.push({ id: raw.id, kind: 'note', text: raw.text, x: raw.x, y: raw.y, w: raw.w })
      return
    }

    issues.push({ path, message: 'an item is an image, a colour or a note' })
  })

  if (images > MOOD_BOARD.maxImages) {
    issues.push({ path: '$.items', message: `at most ${MOOD_BOARD.maxImages} images` })
  }

  return issues.length > 0 ? { ok: false, issues } : { ok: true, board: { items } }
}

/** The board's colours, each once, in board order: what every colour picker offers. */
export function moodBoardColours({ board }: { board: MoodBoardContent }) {
  return [...new Set(board.items.flatMap((item) => (item.kind === 'swatch' ? [item.color] : [])))]
}

export function newItemId({ random = Math.random }: { random?: () => number } = {}) {
  return `m${Date.now().toString(36)}${Math.floor(random() * 0x100000).toString(36)}`
}

export function boardCounts({ board }: { board: MoodBoardContent }) {
  return {
    items: board.items.length,
    images: board.items.filter((item) => item.kind === 'image').length,
  }
}

/** Why another item can't go on, or null. */
export function boardFull({ board, kind }: { board: MoodBoardContent; kind: MoodItem['kind'] }) {
  const counts = boardCounts({ board })

  if (counts.items >= MOOD_BOARD.maxItems) {
    return `The board holds up to ${MOOD_BOARD.maxItems} things. Remove one to add another.`
  }

  if (kind === 'image' && counts.images >= MOOD_BOARD.maxImages) {
    return `The board holds up to ${MOOD_BOARD.maxImages} images. Remove one to add another.`
  }

  return null
}

/**
 * A free-ish spot for a new item: down the board in a loose grid, so new
 * things don't land on top of each other.
 */
export function nextSpot({ board, width, height }: { board: MoodBoardContent; width: number; height: number }) {
  const step = 40
  const overlaps = (x: number, y: number) =>
    board.items.some((item) => {
      const w = itemWidth({ item })
      const h = itemHeight({ item })
      return x < item.x + w && item.x < x + width && y < item.y + h && item.y < y + height
    })

  for (let y = 24; y + height <= MOOD_BOARD.height; y += step) {
    for (let x = 24; x + width <= MOOD_BOARD.width; x += step) {
      if (!overlaps(x, y)) {
        return { x, y }
      }
    }
  }

  const offset = (board.items.length * 24) % 400
  return { x: 24 + offset, y: 24 + offset }
}

export function addItem({ board, item }: { board: MoodBoardContent; item: MoodItem }): MoodBoardContent {
  return { items: [...board.items, clampItem({ item })] }
}

export function updateItem({
  board,
  id,
  patch,
}: {
  board: MoodBoardContent
  id: string
  patch: Partial<Omit<MoodImage, 'id' | 'kind'>> | Partial<Omit<MoodNote, 'id' | 'kind'>> | Partial<Omit<MoodSwatch, 'id' | 'kind'>>
}): MoodBoardContent {
  return {
    items: board.items.map((item) => (item.id === id ? clampItem({ item: { ...item, ...patch } as MoodItem }) : item)),
  }
}

export function removeItem({ board, id }: { board: MoodBoardContent; id: string }): MoodBoardContent {
  return { items: board.items.filter((item) => item.id !== id) }
}

/** Moves an item to the top of the pile. */
export function bringToFront({ board, id }: { board: MoodBoardContent; id: string }): MoodBoardContent {
  const item = board.items.find((entry) => entry.id === id)
  return item && board.items.at(-1)?.id !== id ? { items: [...board.items.filter((entry) => entry.id !== id), item] } : board
}

/**
 * The colours taken from an image laid out in a row under it (or above,
 * when there is no room below). Colours the board already has are skipped.
 */
export function addPaletteUnder({
  board,
  imageId,
  colours,
  makeId = () => newItemId(),
}: {
  board: MoodBoardContent
  imageId: string
  colours: string[]
  makeId?: () => string
}): MoodBoardContent {
  const image = board.items.find((item): item is MoodImage => item.id === imageId && item.kind === 'image')

  if (!image) {
    return board
  }

  const have = new Set(moodBoardColours({ board }))
  const fresh = [...new Set(colours.filter((colour) => HEX.test(colour) && !have.has(colour)))]
  const room = MOOD_BOARD.maxItems - board.items.length
  const take = fresh.slice(0, Math.max(0, room))

  if (take.length === 0) {
    return board
  }

  const size = MOOD_BOARD.swatchSize
  const gap = 8
  const below = image.y + itemHeight({ item: image }) + gap
  const y = below + size <= MOOD_BOARD.height ? below : Math.max(0, image.y - size - gap)
  let next = board

  take.forEach((color, index) => {
    next = addItem({ board: next, item: { id: makeId(), kind: 'swatch', color, x: image.x + index * (size + gap), y } })
  })

  return next
}

/** Undo history for an open board: whole boards, as they are small. */
export type BoardHistory = { past: MoodBoardContent[]; present: MoodBoardContent; future: MoodBoardContent[] }

export function startHistory({ board }: { board: MoodBoardContent }): BoardHistory {
  return { past: [], present: board, future: [] }
}

/** One undo step from `before` (the board when the change began) to `next`. */
export function commit({ history, next, before = history.present }: { history: BoardHistory; next: MoodBoardContent; before?: MoodBoardContent }): BoardHistory {
  if (JSON.stringify(before) === JSON.stringify(next)) {
    return { ...history, present: next }
  }

  return { past: [...history.past, before].slice(-MOOD_BOARD.historyLimit), present: next, future: [] }
}

export function undo({ history }: { history: BoardHistory }): BoardHistory {
  const previous = history.past.at(-1)
  return previous
    ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] }
    : history
}

export function redo({ history }: { history: BoardHistory }): BoardHistory {
  const next = history.future[0]
  return next ? { past: [...history.past, history.present], present: next, future: history.future.slice(1) } : history
}

/** What the API answers for a board. */
export type MoodBoardResponse = { revision: number; content: MoodBoardContent; updatedAt: string | null }
