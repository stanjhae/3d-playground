import type { useEditorStore } from './editor-store'

/**
 * The editor store, for code on every page that only needs it once a page
 * that edits has loaded it (P4, 6 Dec).
 *
 * The store and what it imports (the document model, commands, the
 * graphics catalogue, templates) were about 40 KiB gzip of every page's
 * first download because the app shell touched the store at startup: to
 * wrap its actions for analytics, and to swap its snapshots or clear it
 * when the account changes. None of that matters before the store exists,
 * so the shell reaches it through here instead, and `editor-store.ts`
 * registers itself as it loads. Pages that edit import the store as before.
 */

type EditorStore = typeof useEditorStore
type Listener = (store: EditorStore) => void

let loaded: EditorStore | null = null
const listeners: Listener[] = []

/** Called once by editor-store.ts as it loads: runs every waiting listener, in order. */
export function registerEditorStore(store: EditorStore) {
  loaded = store

  for (const listener of listeners.splice(0)) {
    listener(store)
  }
}

/** The store if a page has loaded it, else null (then there is nothing in it to change). */
export function loadedEditorStore(): EditorStore | null {
  return loaded
}

/** Runs `listener` with the store as soon as it loads, or now if it has. */
export function whenEditorStoreLoads(listener: Listener) {
  if (loaded) {
    listener(loaded)
  } else {
    listeners.push(listener)
  }
}

/** For tests: forget the store and any listeners. */
export function resetEditorStoreHandle() {
  loaded = null
  listeners.length = 0
}
