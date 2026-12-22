import { cn } from './cn'
import { STUDIO_LAYOUT } from './studio-flags'

export const CLOTH_LIST_ID = 'cloth-list'

export function nextClothOpen({
  clothOpen,
  action,
}: {
  clothOpen: boolean
  action: 'toggle' | 'apply-fabric' | 'select-part'
}) {
  if (action === 'toggle') {
    return !clothOpen
  }

  return clothOpen
}

export function clothListVisibilityClass({
  clothOpen,
}: {
  clothOpen: boolean
}) {
  return {
    hidden: !clothOpen,
    flex: clothOpen,
  }
}

export function clothSheetHeightClass({
  clothOpen,
}: {
  clothOpen: boolean
}) {
  return {
    'max-h-[min(28vh,16rem)] overflow-hidden': clothOpen,
  }
}

export function lookSheetFrameClass() {
  return 'pointer-events-none absolute inset-x-0 bottom-0 z-20 flex max-h-[min(58vh,28rem)] flex-col bg-gradient-to-t from-flv-paper via-flv-paper/80 to-transparent px-4 pt-16 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-20 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]'
}

export function lookSheetBodyClass() {
  return 'pointer-events-auto flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto sm:gap-4'
}

/**
 * Studio layout at lg (E12 #163). The header spans the page, and everything
 * else starts below its measured bottom (`STUDIO_CHROME_BOTTOM_VAR`, set by
 * the create route). One tool column (`STUDIO_TOOL_COLUMN`) sits left of the
 * panels on Design and right of the garment on every other step. Nothing
 * overlays the panel canvases.
 */
export const STUDIO_TOOL_COLUMN = '20rem'
/**
 * Where the stage starts at lg (studio redesign, 1 Dec): past the tool rail
 * (`studioRailClass`), and past the open panel beside it. The create route
 * sets it on the section; folding the panel away gives the garment the room.
 */
export const STUDIO_LEFT_VAR = '--studio-left'
export const STUDIO_LEFT_OPEN = '26rem'
export const STUDIO_LEFT_FOLDED = '5.5rem'
/**
 * Where the stage stops at lg (mood board fix, 4 Dec): short of the open mood
 * board (`moodBoardDockClass`), so the garment centres in the room left and
 * stays clear to drop on. The create route sets it on the section.
 */
export const STUDIO_RIGHT_VAR = '--studio-right'
/** The mood board's width at lg: narrow enough on a laptop to leave the garment its room. */
export const MOOD_BOARD_WIDTH = 'min(26rem,30vw)'
/** `STUDIO_RIGHT_VAR` with the board open: the board, its margin and a gap before it. */
export const STUDIO_RIGHT_BOARD = `calc(${MOOD_BOARD_WIDTH} + 1.5rem)`
export const STUDIO_RIGHT_NONE = '0px'
export const STUDIO_CHROME_BOTTOM_VAR = '--studio-chrome-bottom'
export const STUDIO_TOP_VAR = '--studio-top'
/** Below lg, the height of the tools and publishing under the stage (measured by the create route). */
export const STUDIO_TOOLS_HEIGHT_VAR = '--studio-tools-height'

/**
 * Fills the viewport below the sticky site header instead of overflowing it.
 * With the Draw canvas in flow the overlay is the one scroller, so the
 * section never grows past the viewport: at 200% zoom a second, page-level
 * scroll would park focused controls under the sticky header (#163).
 */
export function studioSectionClass({ drawInFlow = false }: { drawInFlow?: boolean } = {}) {
  // `clip`, not `hidden`: a hidden box can still be scrolled by focus or
  // scrollIntoView, which slid the header off a phone and left the tools
  // over the garment. A clip never scrolls. Browsers without `clip` (iOS
  // Safari before 16) keep `hidden` rather than dropping to `visible`.
  const overflow = 'overflow-hidden supports-[overflow:clip]:overflow-clip'
  return drawInFlow
    ? `relative h-[calc(100dvh_-_var(--studio-top,0px))] ${overflow}`
    : // Wide on a phone on its side (392 px tall, 11 Dec layout) the studio fits the screen rather than scroll it.
      `relative h-[calc(100dvh_-_var(--studio-top,0px))] min-h-[30rem] lg:min-h-[min(30rem,100dvh)] ${overflow}`
}

/** Solid, because the steps without a Draw pane run the 3D scene behind it. */
/**
 * The save indicator's box: one size whatever it says (third outside test
 * pass), so the header never grows or reflows when a save starts or ends.
 */
export function saveIndicatorClass() {
  // Said, not shown, on every screen (client review, 21 Dec): the save
  // chip beside it shows the state the same way on a phone and a desk, and
  // retries a stopped save. This keeps the time and who can see it for a reader.
  return 'sr-only'
}

/**
 * The studio bar (studio mode, 26 Nov). The site header is not shown in the
 * studio, so this is the only chrome above the work. At lg it is one row:
 * the way out, name and save state on the left, the steps in the middle,
 * history and the step's buttons on the right. The right keeps its natural
 * width, so Continue is never pushed off screen; the name gives way instead.
 * On a phone, one row too (studio workspace, 2 Dec): the name gives way
 * there as well, and notices wrap below it.
 */
export function studioHeaderClass() {
  return 'pointer-events-auto flex shrink-0 flex-wrap items-center gap-1 border-b border-flv-line bg-flv-paper px-2 pt-[max(0.25rem,env(safe-area-inset-top))] pb-1 lg:absolute lg:inset-x-0 lg:top-0 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] lg:items-center lg:gap-x-4 lg:gap-y-1 lg:px-3 lg:py-1.5'
}

/**
 * The bar's left: the way out, the design's name and its save state. On a
 * phone it never gets narrower than its controls and the name's floor
 * (header overlap, 12 Dec): where the row is too narrow (320 px) history
 * and Publish wrap below it instead of sliding under Save.
 */
export function studioBarStartClass() {
  return 'flex min-w-0 flex-1 items-center gap-2 max-sm:min-w-min max-sm:gap-1'
}

/** History and the step's buttons: the end of the one row on a phone, the bar's middle and right at lg. */
export function studioBarEndClass() {
  // Wrapped below the name at 320 px, it keeps to the right, where it is on one row.
  return 'flex shrink-0 items-center gap-1 max-sm:ml-auto lg:contents'
}

/**
 * The steps without a Draw pane start the scene below the solid header, so it
 * never covers the garment, and stop short of the tool column so the garment
 * centres in the space left. Below lg the scene also stops above the tools
 * and publishing, so the whole tee shows over them. Any shape is safe for
 * publishing: `captureFov` fits the capture to the canvas's aspect.
 */
export function studioSceneClass() {
  return 'relative h-full min-h-80 w-full pt-[var(--studio-chrome-bottom,0px)] pb-[var(--studio-tools-height,0px)] lg:pr-[var(--studio-right,0px)] lg:pb-0 lg:pl-[var(--studio-left,26rem)]'
}

/**
 * The flat sides' column at lg, as a share of what the two columns have
 * (set on the grid from `sidesSplit` in `useStudioMode`).
 */
export const STUDIO_SPLIT_VAR = '--studio-split'

/** The `STUDIO_SPLIT_VAR` value for a share of the width: flat sides to garment, in `fr`. */
export function studioSplitColumns({ split }: { split: number }) {
  return `${(split / (1 - split)).toFixed(3)}fr`
}

/** Below lg only the scene shows here, between the header and the tools, as in `studioSceneClass`. */
export function dualStudioGridClass({ flatSides = true }: { flatSides?: boolean } = {}) {
  // With the flat sides folded away (wide screens), the garment takes the stage.
  // Between the two columns, the splitter's own narrow column takes the gap.
  const columns = flatSides
    ? 'lg:grid-cols-[minmax(0,var(--studio-split,1.5fr))_0.75rem_minmax(0,1fr)] lg:gap-x-0 lg:gap-y-3'
    : 'lg:grid-cols-1 lg:gap-3'
  return `grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(12rem,1fr)] pt-[var(--studio-chrome-bottom,0px)] pb-[var(--studio-tools-height,0px)] ${columns} lg:grid-rows-[minmax(20rem,1fr)] lg:pt-[calc(var(--studio-chrome-bottom,6rem)_+_0.25rem)] lg:pr-[max(0.75rem,var(--studio-right,0px))] lg:pb-3 lg:pl-[var(--studio-left,26rem)]`
}

/**
 * The one tool column at lg: tools scroll above, publishing sits below. Below
 * lg its children stay in the page's flow.
 */
export function studioToolColumnClass({
  open = true,
  singleScroll = false,
}: {
  /** At lg the rail's open entry can fold its panel away. */
  open?: boolean
  /**
   * Preview & Publish: the try-on cards and the publish panel scroll as one
   * column at lg. Two scrollers squeezed the try-on card to a sliver at
   * 900 px tall, and hid it once the publish confirmation opened.
   */
  singleScroll?: boolean
}) {
  return cn(
    'contents lg:pointer-events-auto lg:absolute lg:top-[calc(var(--studio-chrome-bottom,6rem)_+_0.25rem)] lg:bottom-3 lg:left-[5.5rem] lg:w-80 lg:flex-col lg:gap-2',
    open ? 'lg:flex' : 'lg:hidden',
    { 'lg:overflow-y-auto lg:overscroll-contain': singleScroll },
  )
}

/** The camera views float over the bottom of the stage at lg, clear of the tool column and the mood board. */
export function studioCameraBarClass() {
  return 'pointer-events-auto absolute bottom-4 left-[calc(50%_+_(var(--studio-left,26rem)_-_var(--studio-right,0px))_/_2)] -translate-x-1/2'
}

/**
 * The mood board at lg: docked at the right, under the bar, as the tool
 * column is at the left. The stage stops short of it (`STUDIO_RIGHT_VAR`).
 * Below lg it is a full-height sheet: "Place on garment" reaches the cloth.
 */
export function moodBoardDockClass({ lgUp }: { lgUp: boolean }) {
  return lgUp
    ? // Written out in full for Tailwind's scanner: the width is `MOOD_BOARD_WIDTH`.
      'absolute top-[calc(var(--studio-chrome-bottom,6rem)_+_0.25rem)] right-3 bottom-3 z-30 w-[min(26rem,30vw)] rounded-2xl border border-flv-line shadow-[0_12px_32px_rgb(0_0_0/0.16)]'
    : 'fixed inset-0 z-50 h-dvh'
}

/** The tool rail at lg: a slim column at the left, under the bar. */
export function studioRailClass() {
  return 'pointer-events-auto absolute top-[calc(var(--studio-chrome-bottom,6rem)_+_0.25rem)] bottom-3 left-3 z-10'
}

/**
 * Below lg the Draw view puts its one panel canvas in the page flow,
 * between the header and the tools, and the overlay scrolls.
 */
export function studioOverlayClass({ drawInFlow }: { drawInFlow: boolean }) {
  return drawInFlow
    ? 'pointer-events-auto absolute inset-0 z-20 flex flex-col overflow-y-auto overscroll-contain bg-flv-paper'
    : 'pointer-events-none absolute inset-0 z-20 flex flex-col lg:block'
}

/**
 * Below lg, the stage between the header and the tools. Its floor keeps the
 * tee in view on short phones: the tools scroll in what is left. Preview &
 * Publish scrolls as one column on a phone, so its stage can take more of
 * the screen without squeezing anything (UX review 26 Nov, item 5: it was
 * about 230 px tall).
 */
export function studioPhoneStageClass({ singleScroll = false }: { singleScroll?: boolean } = {}) {
  return singleScroll
    ? 'relative min-h-[min(40dvh,24rem)] flex-1 lg:hidden'
    : 'relative min-h-48 flex-1 lg:hidden'
}

/**
 * Below lg, the gutter each side of the Flat view's canvas and the tool
 * sheet (client review, 21 Dec): a thumb there scrolls the column past a
 * canvas or a grid of tiles without drawing or picking anything.
 */
export const PHONE_GUTTER = 'px-6'

export function studioPhoneDrawClass() {
  return `flex h-[min(70dvh,34rem)] min-h-72 shrink-0 flex-col ${PHONE_GUTTER} pb-2`
}

/**
 * Below lg, the bar of tools along the bottom (studio workspace, 2 Dec):
 * five entries that fit any phone, nothing scrolled out of sight. It stays
 * at the bottom however the column above it scrolls.
 */
export function studioPhoneBarClass() {
  return 'pointer-events-auto sticky bottom-0 z-10 shrink-0 border-t border-flv-line bg-flv-paper px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden'
}

/**
 * Below lg on Design, about what the header, the tool bar and the camera
 * views under the stage take together (11 Dec layout): the rest is the
 * stage and the tool sheet.
 */
export const PHONE_STUDIO_CHROME = 184
/**
 * The stage a short phone keeps before the sheet takes its share (client,
 * 392 px Android with Chrome's address bar showing, 13 Dec): at 740 px tall
 * the 42% sheet left a 249 px stage, and the tee drew at a fifth of its width.
 */
export const PHONE_STAGE_FLOOR = 300
/** The least share of a short screen the resting sheet keeps, so its title and first controls still show. */
const SHORT_SHEET_SHARE = 0.3

/**
 * Below lg, the tool sheet's height when nothing has dragged it: the drawer's
 * `half` stop. With the 11 Dec layout (`STUDIO_LAYOUT`) about 37% of the
 * screen, whatever the tool (client feedback: the panel was too small, and
 * the garment changed size from tool to tool), less on a short screen, so
 * the stage keeps `PHONE_STAGE_FLOOR` (the sheet never below 30%); before,
 * 32% at most 288 px. It was 42% with Flat view / 3D view heading the sheet
 * in a row of its own; in the stage's one compact row since 21 Dec (client
 * review), the 46 px that row and the old handle took go to the garment,
 * and the tools keep the room they had.
 */
export const RESTING_SHEET_SHARE = 0.37

export function restingSheetHeight({ viewportHeight, layout = STUDIO_LAYOUT }: { viewportHeight: number; layout?: boolean }) {
  if (!layout) {
    return Math.round(Math.min(viewportHeight * 0.32, 288))
  }

  const share = Math.min(viewportHeight * RESTING_SHEET_SHARE, viewportHeight - PHONE_STUDIO_CHROME - PHONE_STAGE_FLOOR)
  return Math.round(Math.max(viewportHeight * SHORT_SHEET_SHARE, share))
}

/**
 * How tall the tool sheet can be dragged: what the header, the tool bar and
 * the stage's own floor (`studioPhoneStageClass`) leave, so the garment
 * always shows above it. With the 11 Dec layout the header and the bar take
 * about 120 px and the garment keeps about 200, and the resting height is
 * always in range.
 */
export function sheetHeightRange({ viewportHeight, layout = STUDIO_LAYOUT }: { viewportHeight: number; layout?: boolean }) {
  if (layout) {
    return { min: 120, max: Math.max(restingSheetHeight({ viewportHeight, layout }), Math.round(viewportHeight - 320)) }
  }

  return { min: 120, max: Math.max(160, Math.round(viewportHeight - 400)) }
}

/** The phone's tool drawer rests at one of three stops (client review, 21 Dec). */
export type SheetStop = 'peek' | 'half' | 'full'

export const SHEET_STOP_ORDER: readonly SheetStop[] = ['peek', 'half', 'full']

/** What each stop is called where it is said or shown. */
export const SHEET_STOP_WORDS: Record<SheetStop, string> = { peek: 'lowered', half: 'half open', full: 'fully open' }

/**
 * The drawer's three heights: lowered to its handle and a line of the tool
 * (`peek`), resting (`half`, `restingSheetHeight`), and as tall as the
 * garment's floor allows (`full`). Always in `sheetHeightRange`.
 */
export function sheetStops({ viewportHeight, layout = STUDIO_LAYOUT }: { viewportHeight: number; layout?: boolean }): Record<SheetStop, number> {
  const range = sheetHeightRange({ viewportHeight, layout })
  const half = Math.min(range.max, Math.max(range.min, restingSheetHeight({ viewportHeight, layout })))
  return { peek: range.min, half, full: Math.max(half, range.max) }
}

/** Which stop a height is at, or null between stops (mid-drag, or an old height kept from before). */
export function sheetStopAt({ height, stops }: { height: number; stops: Record<SheetStop, number> }): SheetStop | null {
  return SHEET_STOP_ORDER.find((stop) => Math.abs(stops[stop] - height) < 1) ?? null
}

/** A tap on the handle: up a stop, and from the top back down to the lowest, so every stop is a tap or two away. */
export function nextSheetStop({ height, stops }: { height: number; stops: Record<SheetStop, number> }): SheetStop {
  const at = sheetStopAt({ height, stops })

  if (at === null) {
    // Between stops: the next one up, or the lowest past the top.
    return SHEET_STOP_ORDER.find((stop) => stops[stop] > height) ?? 'peek'
  }

  return SHEET_STOP_ORDER[(SHEET_STOP_ORDER.indexOf(at) + 1) % SHEET_STOP_ORDER.length]!
}

/**
 * Below lg with the 11 Dec layout, the stage's height: what the header, the
 * tool sheet and the bar leave. Pinned, so the garment is the same size in
 * every tool; the tools and publishing share the sheet below it.
 */
export const STUDIO_BAR_HEIGHT_VAR = '--studio-bar-height'

export function pinnedStageHeight({ sheet }: { sheet: number }) {
  return `calc(100% - var(${STUDIO_CHROME_BOTTOM_VAR}, 0px) - ${Math.round(sheet)}px - var(${STUDIO_BAR_HEIGHT_VAR}, 4.25rem))`
}

/**
 * At lg on Design, Layers and History hold the bottom of the tool column
 * (studio workspace, 2 Dec), as in Figma and Canva: always in view, with
 * their own scroll, instead of under the tool's controls (below 148 tiles
 * on Graphics). The tool's controls scroll in what is left above.
 *
 * Collapsible (collaborator, 5 Dec, point 6): at 1366×768 the open dock left
 * Graphics one row of tiles. Folded it is its 40px header bar; open it takes
 * at most 30% of the column (was 45%, at least 10rem).
 */
export function studioLayersDockClass({ collapsed = false }: { collapsed?: boolean } = {}) {
  return collapsed
    ? 'pointer-events-auto flex h-10 shrink-0 flex-col border-t border-flv-line'
    : 'pointer-events-auto flex max-h-[30%] min-h-28 shrink-0 flex-col border-t border-flv-line'
}

/** The dock's header: the button that folds and opens it, a 40px bar. */
export function studioLayersDockHeaderClass() {
  return 'flex h-10 w-full shrink-0 items-center justify-between gap-2 px-1 font-body text-xs font-medium tracking-[0.08em] text-flv-ink uppercase hover:text-flv-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-flv-accent'
}

/** Under the header, Layers and History scroll on their own. */
export function studioLayersDockBodyClass() {
  return 'flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain'
}

export function studioPhoneToolsClass({
  drawInFlow = false,
  singleScroll = false,
  pinned = false,
}: {
  drawInFlow?: boolean
  singleScroll?: boolean
  /**
   * Below lg with the stage pinned (`pinnedStageHeight`): the tools fill
   * the sheet under it, less what publishing takes, but never below 5rem.
   */
  pinned?: boolean
} = {}) {
  // With the Draw canvas in flow the whole column scrolls, so tools keep their height.
  if (drawInFlow) {
    return `pointer-events-auto flex shrink-0 flex-col gap-2 ${PHONE_GUTTER}`
  }

  if (pinned) {
    const pinnedBase = `pointer-events-auto flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain ${PHONE_GUTTER} max-lg:min-h-20 max-lg:flex-1 lg:px-0`
    return singleScroll ? `${pinnedBase} lg:shrink-0 lg:grow lg:overflow-visible` : `${pinnedBase} lg:flex-1`
  }

  const base = `pointer-events-auto flex max-h-[min(32vh,18rem)] min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain ${PHONE_GUTTER} lg:max-h-none lg:px-0`

  // In a single-scroll column (`studioToolColumnClass`) the tools keep their
  // own height and grow to fill a short column.
  // Below lg on Preview & Publish (the hint and the description) they keep
  // their own height too, unless the sheet was dragged to one: squeezed by
  // the open review, "Add a description" was cut in half under it (beta
  // audit, 10 Dec). The publish panel scrolls in what is left instead.
  return singleScroll
    ? `${base} max-lg:[&:not([style])]:shrink-0 lg:shrink-0 lg:grow lg:overflow-visible`
    : `${base} lg:flex-1`
}

/**
 * At lg the publish panel holds the bottom of the tool column, below the
 * tools' own scrolling area rather than over it, so it never hides focus.
 * Anchored there, the header settling or a hint going never moves the
 * button out from under a click in progress.
 */
export function studioPhonePublishClass({ singleScroll = false }: { singleScroll?: boolean } = {}) {
  // Below lg the tool bar under it keeps clear of the phone's home indicator.
  const base = `pointer-events-auto flex max-h-[min(34vh,24rem)] shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain ${PHONE_GUTTER} pb-2 empty:hidden focus-visible:outline-offset-[-2px]! lg:px-0 lg:pb-0`

  // In a single-scroll column (Preview & Publish) it follows the options at
  // lg, in its flow (client mockup, 11 Dec: choose the figure and the
  // background, then publish; the header's Publish stays for the quick
  // route). In the flow, not pinned, so nothing scrolls under it: pinned to
  // the column's bottom it covered the controls behind it, the open review
  // (WCAG 2.4.11), then the live panel over the figure picker (beta audit,
  // 10 Dec). Below lg it gives up height to the tools above it
  // (`studioPhoneToolsClass`) and scrolls.
  return singleScroll
    ? `${base} max-lg:shrink lg:max-h-none lg:overflow-visible`
    : `${base} lg:max-h-[70%]`
}

/**
 * Below lg on Preview & Publish the publish panel ends the tools' one scroll
 * (client review, 21 Dec): in their flow, with their gutters, so it neither
 * scrolls on its own nor is pinned over them.
 */
export function studioPhonePublishInToolsClass() {
  return 'pointer-events-auto flex shrink-0 flex-col gap-2 pb-2 focus-visible:outline-offset-[-2px]!'
}

/**
 * The one look for a choice you can click (client photos 6, 9, 11, 11 Dec):
 * bordered and lightly filled, so it reads as a button before it is
 * pressed; the chosen one is solid accent with white words, as in the
 * client's mockups. Used by the Colour / Fabric / Surface tabs, the text
 * buttons, fonts and sizes, trims and the sketch tools.
 *
 * `tile` is a taller choice holding a picture (a pattern, a fabric); it
 * keeps a light fill when chosen so its picture still reads, and marks the
 * choice with the accent border and ring instead.
 */
export function choiceClass({
  selected,
  shape = 'button',
  padded = true,
}: {
  selected: boolean
  shape?: 'button' | 'tile'
  /** False when the caller sets its own padding (`cn` doesn't merge classes, so two would fight). */
  padded?: boolean
}) {
  return cn(
    'min-h-11 rounded-lg border font-body text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flv-accent disabled:cursor-not-allowed disabled:opacity-50',
    shape === 'button'
      ? {
          'border-flv-accent bg-flv-accent text-white': selected,
          'border-flv-field-line/70 bg-flv-line/40 text-flv-ink hover:border-flv-ink hover:bg-white': !selected,
        }
      : {
          'border-flv-accent bg-flv-soft text-flv-ink ring-2 ring-flv-accent': selected,
          'border-flv-field-line/70 bg-flv-line/40 text-flv-ink hover:border-flv-ink hover:bg-white': !selected,
        },
    { 'px-3': padded },
  )
}

/**
 * A tool panel's one bold title (client mockups): what the panel is, in
 * sentence case, above its option groups.
 */
export function panelTitleClass() {
  return 'font-display text-base font-extrabold text-flv-ink'
}

/** An option group's header button (`OptionGroup`): the whole row opens and closes it. */
export function optionGroupHeaderClass() {
  return 'flex min-h-11 w-full items-center gap-2 py-1 text-left font-body text-sm font-semibold text-flv-ink hover:text-flv-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flv-accent'
}

/**
 * A step's panel. At lg it is a card in the tool column. Below lg the tool
 * sheet is already the surface, so the panel is not a second card inside it
 * (owner, 22 Dec: no cards within cards, no wasted width on a phone): no
 * frame, no side padding, a hairline between one panel and the next.
 */
export function railFrameClass() {
  return 'flv-panel flex w-full flex-col gap-3 p-3 max-lg:rounded-none max-lg:border-x-0 max-lg:border-t-0 max-lg:bg-transparent max-lg:px-0 max-lg:shadow-none max-lg:last:border-b-0'
}

/** A card at every width: a callout or a button that must read as one thing. */
export function framedCardClass() {
  return 'flv-panel flex w-full flex-col gap-3 p-3'
}

export function chromeKickerClass() {
  return 'font-body text-xs font-medium tracking-[0.08em] text-flv-accent uppercase'
}

export function chromeTextClass() {
  return 'font-body text-sm font-medium text-flv-ink'
}

export function chromeMutedClass() {
  return 'font-body text-xs text-flv-muted'
}

export function emptyStepClass() {
  return 'flv-panel flex flex-col gap-2 p-4'
}
