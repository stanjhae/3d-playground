import { listRailGarments } from './garments'

/** Rail order, so the filter chips read the same as the garment rail. */
const RAIL_ORDER: readonly string[] = listRailGarments().map((garment) => garment.id)

/** Garment ids, once each, in rail order (any garment off the rail goes last). */
export function orderGarments({ ids }: { ids: Iterable<string> }) {
  const rank = (id: string) => {
    const index = RAIL_ORDER.indexOf(id)
    return index === -1 ? RAIL_ORDER.length : index
  }

  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b))
}

/**
 * The Vote feed's garment chips, from the designs it actually lists. The
 * public board can't be used: it includes the viewer's own designs, which
 * Vote leaves out, so a Gown chip led to nothing (audit). An unfiltered read
 * starts the list afresh (a new account sees its own feed); a filtered read
 * or a further page only adds, so the other chips stay while filtered.
 */
export function feedGarments({
  known,
  designs,
  fresh,
}: {
  known: readonly string[]
  designs: readonly { garmentId: string }[]
  /** The first page of an unfiltered read. */
  fresh: boolean
}) {
  return orderGarments({ ids: [...(fresh ? [] : known), ...designs.map((design) => design.garmentId)] })
}
