import type { CanonicalDocument } from './canonical-document'
import type { DesignSummary } from './flp-api/client'
import { GARMENTS, getGarment } from './garments'
import { garmentOfTemplate } from './template-manifest'

/** How My Studio orders its cards (P3). */
export const STUDIO_SORTS = [
  { id: 'recent', label: 'Recently edited' },
  { id: 'name', label: 'Name' },
  { id: 'created', label: 'Newest first' },
] as const

export type StudioSort = (typeof STUDIO_SORTS)[number]['id']

/** Drafts are private designs; published ones are on the board. */
export const STUDIO_STATUSES = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Drafts' },
  { id: 'published', label: 'Published' },
] as const

export type StudioStatus = (typeof STUDIO_STATUSES)[number]['id']

export type StudioLayout = 'grid' | 'list'

/** What My Studio shows and how; remembered in this browser. */
export type StudioView = {
  sort: StudioSort
  /** A garment id, or 'all'. */
  garment: string
  status: StudioStatus
  layout: StudioLayout
}

export const DEFAULT_STUDIO_VIEW: StudioView = { sort: 'recent', garment: 'all', status: 'all', layout: 'grid' }

const SORT_KEY = 'flp-studio-sort'
const VIEW_KEY = 'flp-studio-view'
const TITLE_MAX = 80
const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function fold({ text }: { text: string }) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase()
}

/** The garment a listed design is drawn on, or null when the list did not say. */
export function summaryGarment({ design }: { design: DesignSummary }): string | null {
  return design.template ? garmentOfTemplate(design.template) : null
}

/** The garments in the list, by name, for the garment filter. */
export function garmentsInList({ designs }: { designs: readonly DesignSummary[] }) {
  const ids = new Set<string>()

  for (const design of designs) {
    const garment = summaryGarment({ design })

    if (garment) {
      ids.add(garment)
    }
  }

  return [...ids]
    .map((id) => ({ id, label: getGarment({ garmentId: id }).label }))
    .sort((a, b) => nameOrder.compare(a.label, b.label))
}

/**
 * Designs whose name has every word of the search, of the chosen garment
 * and status, in the chosen order.
 */
export function visibleDesigns({
  designs,
  query,
  sort,
  garment = 'all',
  status = 'all',
}: {
  designs: readonly DesignSummary[]
  query: string
  sort: StudioSort
  garment?: string
  status?: StudioStatus
}) {
  const words = fold({ text: query }).split(/\s+/).filter(Boolean)
  const matching = designs.filter((design) => {
    if (garment !== 'all' && summaryGarment({ design }) !== garment) {
      return false
    }

    // Link-only designs count as published here: their link is live.
    if (status !== 'all' && (status === 'published') !== (design.visibility !== 'private')) {
      return false
    }

    const title = fold({ text: design.title })
    return words.every((word) => title.includes(word))
  })

  const recent = (a: DesignSummary, b: DesignSummary) => b.updatedAt.localeCompare(a.updatedAt)

  if (sort === 'name') {
    return [...matching].sort((a, b) => nameOrder.compare(a.title, b.title) || recent(a, b))
  }

  if (sort === 'created') {
    return [...matching].sort(
      (a, b) => (b.createdAt ?? b.updatedAt).localeCompare(a.createdAt ?? a.updatedAt) || recent(a, b),
    )
  }

  return [...matching].sort(recent)
}

/**
 * What an empty My Studio list says, for whichever search and filters left
 * it empty: what was looked for, and the button that shows more.
 */
export function emptyListMessage({
  query,
  garmentLabel,
  status,
}: {
  query: string
  /** The garment filter's name ("Hoodie"), or null for every garment. */
  garmentLabel: string | null
  status: StudioStatus
}) {
  const search = query.trim()

  if (garmentLabel === null && status === 'all') {
    return { text: `No designs match “${search}”.`, clear: 'Clear the search' }
  }

  const garment = garmentLabel ? `${garmentLabel.toLowerCase()} ` : ''
  const what =
    status === 'draft' ? `${garment}drafts` : status === 'published' ? `published ${garment}designs` : `${garment}designs`
  const clear = search ? 'Clear the search and filters' : 'Show all designs'

  if (search) {
    return { text: `No ${what} match “${search}”.`, clear }
  }

  if (status === 'published') {
    return { text: `No ${what} yet. Publish a design from its card when you want votes.`, clear }
  }

  if (status === 'draft') {
    return { text: `No ${what}. Everything here is published.`, clear }
  }

  return { text: `No ${what} yet.`, clear }
}

/** "Untitled hoodie": the title a new design of `garmentId` starts with. */
export function untitledTitle({ garmentId }: { garmentId: string }) {
  return `Untitled ${getGarment({ garmentId }).label.toLowerCase()}`
}

/**
 * A design still under the exact name it started with ("Untitled tee"):
 * publishing asks for one. A name the designer chose stays theirs, even
 * one that starts with "Untitled".
 */
export function isUntitled({ title }: { title: string }) {
  const name = title.trim().toLowerCase()
  return GARMENTS.some((garment) =>
    [garment.label, ...(garment.formerLabels ?? [])].some((label) => `untitled ${label.toLowerCase()}` === name),
  )
}

/** The garment a saved document is drawn on, from its own template. */
export function documentGarment({ document }: { document: CanonicalDocument }): string {
  return garmentOfTemplate(document.template)
}

/**
 * "Crest tee" → "Crest tee copy", kept inside the 80-character limit; an
 * untitled design is named after its garment.
 */
export function copyTitle({ title, garmentId = 'tee' }: { title: string; garmentId?: string }) {
  const suffix = ' copy'
  const base = title.trim() || untitledTitle({ garmentId })
  return `${base.slice(0, TITLE_MAX - suffix.length).trimEnd()}${suffix}`
}

export function readStudioSort({ storage }: { storage: Pick<Storage, 'getItem'> | null }): StudioSort {
  try {
    const value = storage?.getItem(SORT_KEY)
    return STUDIO_SORTS.some((sort) => sort.id === value) ? (value as StudioSort) : 'recent'
  } catch {
    return 'recent'
  }
}

export function writeStudioSort({ storage, sort }: { storage: Pick<Storage, 'setItem'> | null; sort: StudioSort }) {
  try {
    storage?.setItem(SORT_KEY, sort)
  } catch {
    // The order just resets next time.
  }
}

type StoredView = Partial<Record<keyof StudioView, unknown>>

/**
 * The remembered view. Anything missing, unknown or unreadable falls back
 * to the default; a sort saved before the filters existed still counts.
 */
export function readStudioView({ storage }: { storage: Pick<Storage, 'getItem'> | null }): StudioView {
  let stored: StoredView = {}

  try {
    const raw = storage?.getItem(VIEW_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    stored = parsed && typeof parsed === 'object' ? (parsed as StoredView) : {}
  } catch {
    stored = {}
  }

  const sort = STUDIO_SORTS.some((each) => each.id === stored.sort)
    ? (stored.sort as StudioSort)
    : readStudioSort({ storage })
  const status = STUDIO_STATUSES.some((each) => each.id === stored.status) ? (stored.status as StudioStatus) : 'all'
  const garment =
    typeof stored.garment === 'string' && GARMENTS.some((each) => each.id === stored.garment) ? stored.garment : 'all'
  const layout: StudioLayout = stored.layout === 'list' ? 'list' : 'grid'

  return { sort, garment, status, layout }
}

export function writeStudioView({ storage, view }: { storage: Pick<Storage, 'setItem'> | null; view: StudioView }) {
  try {
    storage?.setItem(VIEW_KEY, JSON.stringify(view))
  } catch {
    // The view just resets next time.
  }

  writeStudioSort({ storage, sort: view.sort })
}

/**
 * The most designs an account keeps (the database's quota,
 * `supabase/migrations/20261104090000_flp_quotas.sql`). The server decides;
 * My Studio only says so before a create is refused.
 */
export const DESIGN_LIMIT = 20

/** How close to the limit My Studio starts to say how many are left. */
const LIMIT_WARN_FROM = DESIGN_LIMIT - 3

/**
 * The line above the list near or at the limit, or null well below it. At
 * the limit it says what to do, in the server's own words.
 */
export function designLimitNote({ count }: { count: number }) {
  if (count >= DESIGN_LIMIT) {
    return {
      full: true,
      text: `You have ${DESIGN_LIMIT} designs, the most an account can keep. Delete one to create another.`,
    }
  }

  if (count >= LIMIT_WARN_FROM) {
    const left = DESIGN_LIMIT - count
    return { full: false, text: `${count} of ${DESIGN_LIMIT} designs: room for ${left} more.` }
  }

  return null
}
