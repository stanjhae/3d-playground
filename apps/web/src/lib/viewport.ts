import { useSyncExternalStore } from 'react'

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
