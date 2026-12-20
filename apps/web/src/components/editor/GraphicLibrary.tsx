import { useId, useMemo, useState } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import {
  GRAPHIC_ASSETS,
  GRAPHIC_CATEGORIES,
  searchGraphics,
  type GraphicCategory,
} from '../../lib/graphics-library'
import {
  chromeMutedClass,
  chromeTextClass,
  panelTitleClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { PLACEMENT_COPY } from '../../lib/placement-copy'
import { toolIsEmpty } from '../../lib/studio-hints'
import { PRINTED_GRAPHICS_IN_LIBRARY, isPrintedGraphic } from '../../lib/printed-graphics'
import { useLgUp, useTouchFirst } from '../../lib/viewport'
import { GraphicTiles, useAddGraphic } from './GraphicTiles'
import { ToolEmptyState, ToolIntro } from './StudioGuide'

const SectionFill = retryableLazy(() => import('./SectionFill'))

const CATEGORY_CHIPS: { id: GraphicCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  ...GRAPHIC_CATEGORIES.filter((category) => GRAPHIC_ASSETS.some((asset) => asset.category === category.id)),
]

/** Below lg the library is part of the one page of tools, so it comes a screenful at a time. */
const PHONE_PAGE = 24

export function GraphicLibrary() {
  const touch = useTouchFirst()
  const lgUp = useLgUp()
  const [shown, setShown] = useState(PHONE_PAGE)
  const empty = useEditorStore((state) => toolIsEmpty({ tool: 'graphics', layers: state.document.layers }))
  const { add, message, error } = useAddGraphic({ next: 'Drag it on the garment to move it, or resize it under Selected item.' })
  const [category, setCategory] = useState<GraphicCategory | 'all'>('all')
  const [query, setQuery] = useState('')
  const searchId = useId()
  const found = useMemo(() => searchGraphics({ query, category }), [query, category])
  const assets = useMemo(() => found.filter((asset) => PRINTED_GRAPHICS_IN_LIBRARY || !isPrintedGraphic(asset)), [found])
  const page = lgUp ? assets : assets.slice(0, shown)
  const trimmed = query.trim()
  // Looked for here, where they used to be: says where they are now.
  const printedElsewhere = trimmed !== '' && found.length > assets.length

  return (
    <aside className={railFrameClass()}>
      <h2 className={panelTitleClass()}>{FLV_COPY.suggestionsTitle}</h2>
      <ToolIntro tool="graphics" />
      {/* Before the first graphic, the one thing to do; after it, how to place more. */}
      {empty ? (
        <ToolEmptyState tool="graphics" />
      ) : (
        // Said, not only a tooltip a phone never shows: tap to add, drag to move (client clip 4, 11 Dec).
        <p className={chromeMutedClass()} data-graphics-apply>
          {PLACEMENT_COPY.graphicsApply({ touch })}
        </p>
      )}
      {message ? (
        <p className="font-body text-sm text-flv-ink" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="font-body text-sm text-flv-accent" role="status">
          {error}
        </p>
      ) : null}
      <label className="sr-only" htmlFor={searchId}>
        Search graphics
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        placeholder="Search: rose, skull, stars…"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value)
          setShown(PHONE_PAGE)
        }}
        className="min-h-11 w-full border border-flv-line bg-flv-paper px-3 font-body text-sm text-flv-ink placeholder:text-flv-muted focus:border-flv-accent"
      />
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Graphic categories">
        {CATEGORY_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={category === chip.id}
            onClick={() => {
              setCategory(chip.id)
              setShown(PHONE_PAGE)
            }}
            className={cn('min-h-11 shrink-0 rounded-full border px-3 whitespace-nowrap', chromeTextClass(), {
              'border-flv-accent text-flv-accent': category === chip.id,
              'border-flv-line text-flv-muted hover:text-flv-accent': category !== chip.id,
            })}
          >
            {chip.label}
          </button>
        ))}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {assets.length === 1 ? '1 graphic' : `${assets.length} graphics`}
      </p>
      {printedElsewhere ? (
        <p role="status" data-printed-elsewhere className="rounded-lg bg-flv-soft px-3 py-2 font-body text-sm text-flv-ink">
          Printed pockets, buttons and zips are in Sewing pattern &amp; pockets.
        </p>
      ) : null}
      {assets.length === 0 ? (
        <div className="flex flex-col items-start gap-2 border border-dashed border-flv-line p-3">
          <p className={chromeMutedClass()}>
            {trimmed ? `No graphics match “${trimmed}”.` : 'No graphics here yet.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setCategory('all')
            }}
            className={cn('min-h-11 border border-flv-line px-3 hover:border-flv-accent hover:text-flv-accent', chromeTextClass())}
          >
            Show all graphics
          </button>
        </div>
      ) : (
        <>
          {/* One scroll on a phone, the page of tools, with a gutter each side a thumb can scroll by;
              beside the garment the library keeps its own, so what follows stays in sight. */}
          <GraphicTiles
            label="Graphics library"
            assets={page}
            onAdd={add}
            className="grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] px-7 lg:max-h-[min(30rem,60vh)] lg:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] lg:overflow-y-auto lg:pr-1 lg:pl-0"
          />
          {page.length < assets.length ? (
            <button
              type="button"
              onClick={() => setShown((count) => count + PHONE_PAGE)}
              className={cn('mx-7 min-h-11 rounded-lg border border-flv-line px-3 text-flv-ink hover:border-flv-accent hover:text-flv-accent', chromeTextClass())}
            >
              Show more graphics ({assets.length - page.length} left)
            </button>
          ) : null}
        </>
      )}
      {/* The selected graphic over a whole side in one click (writer W). After
          the graphics, which are what this tab is for. */}
      <ToolSuspense>
        <SectionFill />
      </ToolSuspense>
    </aside>
  )
}
