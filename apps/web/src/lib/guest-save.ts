import { create } from 'zustand'

/**
 * Saving for everyone (client review, 21 Dec). A guest's design is kept in
 * this browser (`design-draft.ts`), and the studio says so after every
 * change, as it says "Saved" for a design in an account. Signing up carries
 * the draft into the new account (`guest-adopt.ts`); this file holds what
 * the studio needs around that: the guest's save state, asking the browser
 * to keep the draft, what Save & exit does, and when to offer sign-up.
 */

/** Where a guest's draft is: being written, written, or the write failed (storage full or refused). */
export type GuestSaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

export const useGuestSave = create<{ status: GuestSaveStatus }>(() => ({ status: 'idle' }))

type PersistentStorage = Pick<StorageManager, 'persist' | 'persisted'>

let persistAsked = false

/**
 * Asks the browser once a page load to keep this site's storage, so a
 * guest's draft is not cleared to free space. Browsers may say no (Chrome
 * decides by how much the site is used; Safari asks nothing); the draft is
 * kept either way, only less surely. Never throws.
 */
export async function askToKeepGuestStorage({
  storage = typeof navigator === 'undefined' ? undefined : navigator.storage,
}: { storage?: PersistentStorage } = {}): Promise<boolean> {
  if (persistAsked || !storage?.persist) {
    return false
  }

  persistAsked = true

  try {
    if (await storage.persisted?.()) {
      return true
    }

    return await storage.persist()
  } catch {
    return false
  }
}

/** For tests: forget that the browser was asked. */
export function resetGuestStorageAsk() {
  persistAsked = false
}

type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const sessionStore = (): SessionStore | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

const EXIT_AFTER_SIGN_UP = 'flv:exit-after-sign-up'

/** Save & exit as a guest: once signed up, the carried design opens My Studio, not the studio. */
export function noteExitAfterSignUp({ storage = sessionStore() }: { storage?: SessionStore | null } = {}) {
  try {
    storage?.setItem(EXIT_AFTER_SIGN_UP, '1')
  } catch {
    // Without session storage the design still carries over; it opens in the studio instead.
  }
}

/** True once after `noteExitAfterSignUp`. */
export function takeExitAfterSignUp({ storage = sessionStore() }: { storage?: SessionStore | null } = {}) {
  try {
    const noted = storage?.getItem(EXIT_AFTER_SIGN_UP) === '1'
    storage?.removeItem(EXIT_AFTER_SIGN_UP)
    return noted
  } catch {
    return false
  }
}

/** What Save & exit does, from who is designing and what is open. */
export type SaveExitPlan =
  /** Nothing to keep (a fresh draft with no change): just leave. */
  | 'leave'
  /** An account design: send what is waiting, then leave. */
  | 'save-then-leave'
  /** A signed-in fresh draft with a change not yet in the account: make the design, then leave. */
  | 'create-then-leave'
  /** A guest with work: ask them to sign up, which carries it into the new account. */
  | 'sign-up'

export function saveExitPlan({ signedIn, cloud, hasWork }: { signedIn: boolean; cloud: boolean; hasWork: boolean }): SaveExitPlan {
  if (cloud) {
    return 'save-then-leave'
  }

  if (!hasWork) {
    return 'leave'
  }

  return signedIn ? 'create-then-leave' : 'sign-up'
}

/** Real changes a guest makes before "Keep this design: sign up" is offered: never on arrival. */
export const KEEP_PROMPT_AFTER = 3

const KEEP_PROMPT_DISMISSED = 'flv:keep-prompt-dismissed'

/** Closed once, it stays closed for the rest of the visit (this tab's session). */
export function keepPromptDismissed({ storage = sessionStore() }: { storage?: SessionStore | null } = {}) {
  try {
    return storage?.getItem(KEEP_PROMPT_DISMISSED) === '1'
  } catch {
    return false
  }
}

export function dismissKeepPrompt({ storage = sessionStore() }: { storage?: SessionStore | null } = {}) {
  try {
    storage?.setItem(KEEP_PROMPT_DISMISSED, '1')
  } catch {
    // Kept for this page load by the caller's own state.
  }
}

/** Whether the keep prompt is due: a guest, enough real changes, work worth keeping, not closed before. */
export function keepPromptDue({ signedIn, changes, hasWork, dismissed }: { signedIn: boolean; changes: number; hasWork: boolean; dismissed: boolean }) {
  return !signedIn && !dismissed && hasWork && changes >= KEEP_PROMPT_AFTER
}

/**
 * Whether the designer is in the middle of something the prompt must not
 * interrupt: a stroke or a drag on the garment, a finger or button held
 * down, or typing in a field. The prompt waits until they let go.
 */
export function busyForPrompt({
  drawing,
  dragging,
  pointerDown,
  typing,
}: {
  drawing: boolean
  dragging: boolean
  pointerDown: boolean
  typing: boolean
}) {
  return drawing || dragging || pointerDown || typing
}

/** True when focus is somewhere that takes typing. */
export function isTypingTarget(element: Element | null) {
  if (!element) {
    return false
  }

  if ((element as HTMLElement).isContentEditable) {
    return true
  }

  if (element.tagName === 'TEXTAREA') {
    return true
  }

  if (element.tagName === 'INPUT') {
    const type = (element as HTMLInputElement).type
    return !['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'file', 'image'].includes(type)
  }

  return false
}
