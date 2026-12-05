/** Where the Vote page's Compare two promo remembers it was dismissed, per browser. */
export const COMPARE_PROMO_KEY = 'flv.vote.comparePromoDismissed'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function storage(): StorageLike | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** True once the promo was dismissed in this browser. Unreadable storage counts as not dismissed. */
export function comparePromoDismissed({ store = storage() }: { store?: StorageLike } = {}) {
  try {
    return store?.getItem(COMPARE_PROMO_KEY) === '1'
  } catch {
    return false
  }
}

/** Remembers the dismissal; in private mode or with storage off it lasts this visit only. */
export function rememberComparePromoDismissed({ store = storage() }: { store?: StorageLike } = {}) {
  try {
    store?.setItem(COMPARE_PROMO_KEY, '1')
  } catch {
    return
  }
}
