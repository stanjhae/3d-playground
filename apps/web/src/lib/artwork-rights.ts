/**
 * The one-time "this artwork is mine to use" confirmation before a first
 * upload (validation report Phase 2: ownership and consent). Asked once per
 * account in this browser, or once per browser for a guest; kept only here,
 * never sent to the server (`docs/decisions.md`, 9 Dec).
 */
export const ARTWORK_RIGHTS_COPY = {
  title: 'Upload your own artwork',
  body: 'Only upload images you made or have permission to use. Logos, photos and characters often belong to someone else.',
  confirm: 'I own it or may use it',
  cancel: 'Cancel',
} as const

const PREFIX = 'flv:artwork-rights:v1:'

export function artworkRightsKey({ ownerId }: { ownerId: string | null }) {
  return `${PREFIX}${ownerId ?? 'guest'}`
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | null

function defaultStore(): Store {
  return typeof window === 'undefined' ? null : window.localStorage
}

export function artworkRightsConfirmed({
  ownerId,
  storage = defaultStore(),
}: {
  ownerId: string | null
  storage?: Store
}) {
  try {
    return storage?.getItem(artworkRightsKey({ ownerId })) === 'yes'
  } catch {
    // Blocked storage: ask again rather than assume.
    return false
  }
}

export function confirmArtworkRights({ ownerId, storage = defaultStore() }: { ownerId: string | null; storage?: Store }) {
  try {
    storage?.setItem(artworkRightsKey({ ownerId }), 'yes')
  } catch {
    // Full or blocked storage: the person is asked again next time.
  }
}
