import type { CanonicalPattern, PatternTrims } from '../pattern/pattern-document'
import { trimIssues, withTrims } from '../pattern/trims'

/**
 * Redrawing a design keeps its trims (pockets, buttons, the rib collar)
 * where they still fit the new pieces: the sketch makes the same piece ids
 * (front, back, sleeves), so a pocket stays where it was on the front.
 * A trim the new outline leaves outside, over an edge, or overlapping
 * another is dropped rather than moved, and named so the user is told.
 */
export function carryTrims({ from, to }: { from: CanonicalPattern | null; to: CanonicalPattern }): { pattern: CanonicalPattern; dropped: string[] } {
  const old = from?.trims

  if (!old) {
    return { pattern: to, dropped: [] }
  }

  const pieces = new Set(to.pieces.map((piece) => piece.id))
  const dropped: string[] = []
  const onPiece = <T extends { piece: string }>(list: T[] | undefined, noun: string) =>
    (list ?? []).filter((trim) => {
      const kept = pieces.has(trim.piece)
      if (!kept) dropped.push(noun)
      return kept
    })
  // Ribbed cuffs and hem band go with the garment, not a piece: they're knitted on wherever its sleeve ends and hem now are.
  let trims: PatternTrims = { pockets: onPiece(old.pockets, 'a pocket'), buttons: onPiece(old.buttons, 'a button'), collar: old.collar, ...(old.cuffs ? { cuffs: old.cuffs } : {}), ...(old.hem ? { hem: old.hem } : {}) }

  // Drop whatever the new outline doesn't hold, one round at a time: taking one trim away can't make another stop fitting.
  for (let round = 0; round < 20; round += 1) {
    const issues = trimIssues({ pattern: withTrims({ pattern: to, trims }) })

    if (issues.length === 0) {
      break
    }

    const bad = new Set(issues.flatMap((issue) => ('trim' in issue ? [issue.trim] : [])))
    const collar = issues.some((issue) => issue.code === 'collar-no-neck')
    dropped.push(
      ...(trims.pockets ?? []).filter((pocket) => bad.has(pocket.id)).map(() => 'a pocket'),
      ...(trims.buttons ?? []).filter((button) => bad.has(button.id)).map(() => 'a button'),
      ...(collar && trims.collar ? ['the collar'] : []),
    )
    trims = {
      pockets: trims.pockets?.filter((pocket) => !bad.has(pocket.id)),
      buttons: trims.buttons?.filter((button) => !bad.has(button.id)),
      collar: collar ? undefined : trims.collar,
    }

    if (bad.size === 0 && !collar) {
      break
    }
  }

  return { pattern: withTrims({ pattern: to, trims }), dropped }
}

/** "a pocket and 2 buttons didn't fit the new outline": the dropped trims in a sentence, or null. */
export function droppedTrimsText(dropped: readonly string[]): string | null {
  if (dropped.length === 0) {
    return null
  }

  const pockets = dropped.filter((entry) => entry === 'a pocket').length
  const buttons = dropped.filter((entry) => entry === 'a button').length
  const parts = [
    pockets === 1 ? 'a pocket' : pockets > 1 ? `${pockets} pockets` : null,
    buttons === 1 ? 'a button' : buttons > 1 ? `${buttons} buttons` : null,
    dropped.includes('the collar') ? 'the collar' : null,
  ].filter((part): part is string => part !== null)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} didn’t fit the new outline, so ${dropped.length === 1 ? 'it was' : 'they were'} taken off.`
}
