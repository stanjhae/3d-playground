import { useSyncExternalStore } from 'react'

import { STUDIO_LAYOUT } from './studio-flags'

const LG_QUERY = '(min-width: 1024px)'

export function subscribeLgUp({
  onStoreChange,
}: {
  onStoreChange: () => void
}) {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }

  const media = window.matchMedia(LG_QUERY)
  media.addEventListener('change', onStoreChange)
  return () => {
    media.removeEventListener('change', onStoreChange)
  }
}

export function lgUpSnapshot() {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false
  }

  return window.matchMedia(LG_QUERY).matches
}

export function lgUpServerSnapshot() {
  return false
}

export function useLgUp() {
  return useSyncExternalStore(
    (onStoreChange) => subscribeLgUp({ onStoreChange }),
    lgUpSnapshot,
    lgUpServerSnapshot,
  )
}

/**
 * Where the studio switches from the phone layout (stage, tool panel, bottom
 * bar) to the wide one (rail and panel at the left, garment at the right).
 * With the studio layout of 11 Dec (`STUDIO_LAYOUT`) a tablet and a phone on
 * its side take the wide layout from 768 px; without it, only from 1024 px.
 */
export function studioWideQuery({ layout = STUDIO_LAYOUT }: { layout?: boolean } = {}) {
  return layout ? '(min-width: 768px)' : LG_QUERY
}

/**
 * Set on `<html>` by the studio while it is wide, so its `lg:` classes apply
 * from `studioWideQuery` rather than only from 1024 px (`styles.css`).
 */
export const STUDIO_WIDE_ATTRIBUTE = 'data-studio-wide'

type AttributeRoot = { hasAttribute: (name: string) => boolean }
type ObserverLike = { observe: (target: never, options: MutationObserverInit) => void; disconnect: () => void }

/**
 * Whether `root` carries an attribute, kept current for `useSyncExternalStore`:
 * read in render, never straight from the DOM, so a component re-renders when
 * another sets it (review of #556: the 3D camera kept the phone seat after
 * the studio turned wide, until something else re-rendered it).
 */
export function attributeStore({
  root,
  name,
  Observer = typeof MutationObserver === 'undefined' ? null : MutationObserver,
}: {
  root: AttributeRoot | null
  name: string
  Observer?: (new (callback: () => void) => ObserverLike) | null
}) {
  return {
    subscribe(onStoreChange: () => void) {
      if (!root || !Observer) {
        return () => {}
      }

      const observer = new Observer(onStoreChange)
      observer.observe(root as never, { attributes: true, attributeFilter: [name] })
      return () => observer.disconnect()
    },
    snapshot() {
      return root ? root.hasAttribute(name) : false
    },
  }
}

const studioWideMark = attributeStore({ root: typeof document === 'undefined' ? null : document.documentElement, name: STUDIO_WIDE_ATTRIBUTE })

/** The studio's wide layout as the studio has marked it (`STUDIO_WIDE_ATTRIBUTE`), kept current. */
export function useStudioWideMark() {
  return useSyncExternalStore(studioWideMark.subscribe, studioWideMark.snapshot, () => false)
}

export function studioWideSnapshot() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(studioWideQuery()).matches
}

function subscribeStudioWide(onStoreChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }

  const media = window.matchMedia(studioWideQuery())
  media.addEventListener('change', onStoreChange)
  return () => {
    media.removeEventListener('change', onStoreChange)
  }
}

/** The studio's wide layout (`studioWideQuery`), kept current. False before hydration. */
export function useStudioWide() {
  return useSyncExternalStore(subscribeStudioWide, studioWideSnapshot, () => false)
}

const SM_QUERY = '(min-width: 640px)'

function subscribeSmUp(onStoreChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }

  const media = window.matchMedia(SM_QUERY)
  media.addEventListener('change', onStoreChange)
  return () => {
    media.removeEventListener('change', onStoreChange)
  }
}

function smUpSnapshot() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(SM_QUERY).matches
}

/** Tailwind's `sm` and up. False in the prerendered page, until hydration. */
export function useSmUp() {
  return useSyncExternalStore(subscribeSmUp, smUpSnapshot, () => false)
}

/** A phone or tablet: no hover, a finger for a pointer. */
const TOUCH_QUERY = '(hover: none), (pointer: coarse)'

type KeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }

/** Keys an on-screen keyboard doesn't send: a chord, or a key for moving about. */
const HARDWARE_KEYS = new Set(['Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

/** Whether a key press came from a real keyboard rather than a phone's own. */
export function isHardwareKey({ key, ctrlKey, metaKey, altKey }: KeyLike) {
  if (key === 'Unidentified' || key === 'Process') {
    return false
  }

  return ctrlKey || metaKey || altKey || HARDWARE_KEYS.has(key) || /^F\d{1,2}$/.test(key)
}

let keyboardSeen = false
const keyboardListeners = new Set<() => void>()

/** Notes a key press; the first from a real keyboard ends touch-first (a tablet with a keyboard). */
export function noteKey(event: KeyLike) {
  if (keyboardSeen || !isHardwareKey(event)) {
    return
  }

  keyboardSeen = true

  for (const listener of keyboardListeners) {
    listener()
  }
}

/** For tests. */
export function resetKeyboardSeen() {
  keyboardSeen = false
}

/**
 * Touch-first: a phone or tablet with no keyboard seen yet. Placement says
 * "tap to add, drag to move" and key shortcuts stay out of sight there
 * (client feedback, 11 Dec). False before hydration, and on a laptop.
 */
export function touchFirstSnapshot() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(TOUCH_QUERY).matches && !keyboardSeen
}

function subscribeTouchFirst(onStoreChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }

  const media = window.matchMedia(TOUCH_QUERY)
  const onKey = (event: KeyboardEvent) => noteKey(event)
  media.addEventListener('change', onStoreChange)
  keyboardListeners.add(onStoreChange)
  window.addEventListener('keydown', onKey, true)
  return () => {
    media.removeEventListener('change', onStoreChange)
    keyboardListeners.delete(onStoreChange)
    window.removeEventListener('keydown', onKey, true)
  }
}

/** `touchFirstSnapshot`, kept current. */
export function useTouchFirst() {
  return useSyncExternalStore(subscribeTouchFirst, touchFirstSnapshot, () => false)
}
