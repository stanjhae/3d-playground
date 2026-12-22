import { Link } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '../../lib/cn'
import type { BoardEntry } from '../../lib/flp-api/publication'
import { garmentCredit, getGarment } from '../../lib/garments'
import { GownCredit } from '../editor/GownCredit'

/**
 * The grid the tiles sit in. Each tile spans five of its rows as a subgrid
 * (picture, title, garment and designer, votes, credit), so every part
 * lines up across a row however long a title or credit runs.
 *
 * Two to a row on a phone and five on a wide screen (owner, 22 Dec: one
 * card filled a phone's screen, and a 1440 px window showed three with wide
 * margins). The picture keeps its own 4:5 and runs to the card's edges, so
 * with its lines of text a card stands about 9:16.
 */
export function designTileGridClass() {
  return 'grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
}

/** The page column the tile grids sit in: nearly the whole window, with slim gutters. */
export function listingPageClass() {
  return 'mx-auto flex w-full max-w-[96rem] flex-col px-3 sm:px-6'
}

/**
 * One design on Vote and Ranking, the same compact layout on both (visual
 * audit, 6 Dec: some cards read "By Fire Dress · Dress" on one line, others
 * spread the garment, "By @handle" and the votes over three). Title, then
 * "Garment · by Name", then the votes, then the model's credit.
 */
export function DesignTile({
  design,
  badge,
  eager = false,
  priority = false,
  votes,
  className,
  picturePending = false,
}: {
  design: Pick<BoardEntry, 'slug' | 'title' | 'image' | 'garmentId' | 'displayName' | 'ownerHandle'>
  /** Over the picture's corner: Needs votes, a rank. */
  badge?: ReactNode
  eager?: boolean
  /**
   * The page's largest paint on a phone (the top tile): fetched first, ahead
   * of the fonts and below-the-fold pictures. Implies `eager`.
   */
  priority?: boolean
  /** The tally, or the Vote button. */
  votes: ReactNode
  /** Extra classes on the card, e.g. a fixed width in a scrolling row. */
  className?: string
  /**
   * Its pictures are still being made: the front's address answers 404
   * until they are, so a note stands in for a broken picture (review of #556).
   */
  picturePending?: boolean
}) {
  const name = design.displayName ?? (design.ownerHandle ? `@${design.ownerHandle}` : null)

  return (
    <li className={cn('flv-panel relative row-span-5 grid grid-rows-subgrid gap-y-1 pb-2.5 [&>:not(:first-child)]:mx-2.5 sm:[&>:not(:first-child)]:mx-3', className)}>
      {/* To the card's edges: no frame inside a frame. */}
      <div className="relative mb-1 overflow-hidden rounded-t-[inherit] border-b border-flv-line bg-flv-soft">
        {badge ? <span className="absolute top-2 left-2 z-10 flex gap-1">{badge}</span> : null}
        {picturePending ? (
          <div
            role="img"
            aria-label={`${design.title}: pictures are being made`}
            data-picture-pending
            className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 px-4 text-center"
          >
            <LoaderCircle aria-hidden className="size-6 animate-spin text-flv-muted motion-reduce:animate-none" />
            <span aria-hidden className="font-body text-sm text-flv-muted">
              Pictures are being made
            </span>
          </div>
        ) : (
          <img
            src={design.image}
            alt={`${design.title}, front view`}
            loading={eager || priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            className="aspect-[4/5] w-full object-contain"
          />
        )}
      </div>
      <h2 className="font-display text-base leading-6 text-flv-ink [overflow-wrap:anywhere] sm:text-lg sm:leading-6">
        {/* One link per card: it stretches over the whole card, so the picture opens it too. */}
        <Link
          to="/s/$slug"
          params={{ slug: design.slug }}
          // A block a line tall: the link itself is a 24 px target (WCAG 2.5.8), whatever the type size.
          className="inline-block after:absolute after:inset-0 after:rounded-[inherit] hover:text-flv-accent"
        >
          {design.title}
        </Link>
      </h2>
      {/* Above the card's link: the designer, the Vote button and the credit are links of their own. */}
      <p data-testid="design-byline" className="relative z-10 w-fit font-body text-xs text-flv-muted sm:text-sm">
        {getGarment({ garmentId: design.garmentId }).label}
        {name ? (
          <>
            {' · by '}
            {design.ownerHandle ? (
              <Link
                to="/u/$handle"
                params={{ handle: design.ownerHandle }}
                // Underlined in dark, where ink and the muted words around it are too close to tell a link by colour (WCAG 1.4.1).
                className="text-flv-ink underline-offset-2 hover:text-flv-accent hover:underline dark:underline"
              >
                {name}
              </Link>
            ) : (
              name
            )}
          </>
        ) : null}
      </p>
      <div className="relative z-10 w-fit font-body text-sm text-flv-muted">{votes}</div>
      {/* Always there, so the rows line up whether a garment has a credit or not. */}
      <div className="relative z-10 w-fit">
        <CardCredit garmentId={design.garmentId} />
      </div>
    </li>
  )
}

/**
 * The model's credit on a card, folded to one small "Credits" (beginner and
 * benchmark audits, 10 Dec: "T-SHIRT BY … · CC BY 4.0" in capitals on every
 * card, as loud as the votes). Opened, it is the same credit as the share
 * page's, with the model's page and the licence linked, so the attribution
 * the licence asks for is still one tap away on every card.
 */
function CardCredit({ garmentId }: { garmentId: string }) {
  if (!garmentCredit({ garmentId })) {
    return null
  }

  return (
    <details className="font-body text-xs text-flv-muted">
      <summary className="inline-flex min-h-6 cursor-pointer list-none items-center underline-offset-2 hover:text-flv-ink hover:underline [&::-webkit-details-marker]:hidden">
        Credits
      </summary>
      <div className="pt-1">
        <GownCredit garmentId={garmentId} />
      </div>
    </details>
  )
}
