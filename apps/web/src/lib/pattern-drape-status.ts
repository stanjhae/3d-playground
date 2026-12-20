import { create } from 'zustand'

import { bodyKeyOf } from './avatar-body-key'
import { loadedEditorStore } from './editor-store-handle'
import { isTryOn } from './try-on'

/**
 * How the studio's pattern drape is going, for the "Draping…" chip. Kept
 * apart from the solver so the chip doesn't pull the cloth code into the
 * main bundle.
 */
export type DrapeStatus = {
  state: 'idle' | 'draping' | 'ready' | 'failed'
  /** 0 to 1 while draping. */
  progress: number
  /** Drapes the studio has run this session (stored meshes don't count). */
  runs: number
  /** The figure the cloth on the stage is for (`bodyKeyOf`); null when it is on its own. */
  on: string | null
}

export const usePatternDrape = create<DrapeStatus>()(() => ({ state: 'idle', progress: 0, runs: 0, on: null }))

/** What the stage should be showing draped: on which figure (null: on its own), or 'nothing' for a design with no pattern. */
function wanted(): { on: string | null } | 'nothing' {
  const editor = loadedEditorStore()?.getState()

  if (!editor?.document.pattern) {
    return 'nothing'
  }

  return { on: isTryOn(editor) ? bodyKeyOf({ measurements: editor.avatarMeasurements }) : null }
}

/**
 * Whether what the stage shows is finished cloth, for the figure it should
 * be on. 'idle' is finished only for a design with no pattern: with one, its
 * garment is between two mounts (a figure just put on or taken off) and its
 * drape hasn't been asked for yet. A drape ready for another figure, or for
 * none, is the last one, not this one.
 */
export function drapeSettled({ status, want }: { status: Pick<DrapeStatus, 'state' | 'on'>; want: { on: string | null } | 'nothing' }) {
  if (want === 'nothing') {
    return status.state !== 'draping'
  }

  return (status.state === 'ready' || status.state === 'failed') && status.on === want.on
}

const nextFrame = () => new Promise<void>((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve)))

/**
 * Resolves once the stage's drape is settled (`drapeSettled`): 'ready' or
 * 'failed', 'idle' when the design has no pattern, or 'timeout'. Publishing
 * and stills wait on it, so a photo never shows a garment mid-drape; what
 * takes the photo must not go ahead on 'failed' or 'timeout'.
 */
export async function waitForDrape({ timeoutMs = 30_000 }: { timeoutMs?: number } = {}): Promise<DrapeStatus['state'] | 'timeout'> {
  if (wanted() !== 'nothing') {
    // An edit or a figure picked just now reaches the stage, and its drape starts, within a frame or two.
    await nextFrame()
    await nextFrame()
  }

  const settled = (status: DrapeStatus) => drapeSettled({ status, want: wanted() })
  const now = usePatternDrape.getState()

  if (settled(now)) {
    return now.state
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe()
      resolve('timeout')
    }, timeoutMs)
    const unsubscribe = usePatternDrape.subscribe((status) => {
      if (settled(status)) {
        clearTimeout(timer)
        unsubscribe()
        resolve(status.state)
      }
    })
  })
}

/** Thrown instead of photographing a garment whose drape didn't finish; its message is for the person. */
export class DrapeNotReady extends Error {
  constructor({ reason, worn = false }: { reason: 'timeout' | 'failed'; worn?: boolean }) {
    super(
      reason === 'timeout'
        ? 'The garment is still draping, so nothing was made. Wait until it settles, then try again.'
        : worn
          ? 'The garment couldn’t be draped on this figure, so nothing was made. Pick another figure, or none, then try again.'
          : 'This pattern couldn’t be draped, so nothing was made. Undo the last change, then try again.',
    )
    this.name = 'DrapeNotReady'
  }
}

/** `waitForDrape` for whatever takes a picture: throws `DrapeNotReady` rather than let it photograph unfinished cloth. */
export async function requireDrape({ timeoutMs }: { timeoutMs?: number } = {}) {
  const state = await waitForDrape({ timeoutMs })

  if (state === 'timeout' || state === 'failed') {
    throw new DrapeNotReady({ reason: state, worn: usePatternDrape.getState().on !== null })
  }
}
