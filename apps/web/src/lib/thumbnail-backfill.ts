/**
 * Backfilled 3D card stills (collaborator point 13, beta audit 6 Dec). The
 * studio takes a design's 3D still only once it is edited, so a design
 * nobody has reopened kept its flat outline in My Studio. A card that loads
 * its flat still asks for one here (`designThumbnail`, as each card nears
 * the screen); while My Studio is open and idle,
 * `ThumbnailBackfill` draws them one at a time offscreen and stores each as
 * that version's private still, and the card swaps it in.
 *
 * A page session draws at most `backfillCap` stills, each design version
 * once (a failure isn't retried until the next visit), and none under
 * Save-Data.
 */

export type BackfillJob = { designId: string; seq: number }

/** At most this many stills per page session: a phone draws fewer. */
export function backfillCap({ saveData = false, coarsePointer = false }: { saveData?: boolean; coarsePointer?: boolean }) {
  return saveData ? 0 : coarsePointer ? 4 : 12
}

/** A queue of designs waiting for a still, in the order their cards asked. */
export function createBackfillQueue({ cap }: { cap: number }) {
  const waiting = new Map<string, number>()
  // Every version taken off the queue this session, done or failed.
  const taken = new Set<string>()
  const listeners = new Set<() => void>()
  const tell = () => listeners.forEach((listener) => listener())
  const size = () => (taken.size < cap ? waiting.size : 0)

  return {
    /** A card shows its flat still: ask for a 3D one of version `seq`. */
    request({ designId, seq }: BackfillJob) {
      if (!taken.has(`${designId}:${seq}`) && waiting.get(designId) !== seq) {
        waiting.set(designId, seq)
        tell()
      }
    },
    /** The next design to draw, now marked as taken, or null when none is due. */
    take(): BackfillJob | null {
      const [next] = waiting

      if (!next || !size()) {
        return null
      }

      const [designId, seq] = next
      waiting.delete(designId)
      taken.add(`${designId}:${seq}`)
      tell()
      return { designId, seq }
    },
    size,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** My Studio's queue. */
export const thumbnailBackfill = createBackfillQueue({
  cap:
    typeof window === 'undefined'
      ? 0
      : backfillCap({
          saveData: (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true,
          coarsePointer: window.matchMedia?.('(pointer: coarse)').matches === true,
        }),
})

/** Settles once the browser is idle (no input or frame due), at most 4 s later. */
export function whenIdle() {
  return new Promise((resolve) =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(resolve, { timeout: 4_000 }) : setTimeout(resolve, 200),
  )
}
