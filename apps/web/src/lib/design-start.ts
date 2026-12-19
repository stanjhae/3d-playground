import { create } from 'zustand'

import { track } from './assumption-events'
import type { CanonicalDocument } from './canonical-document'
import { createEmptyCanonicalDocument } from './canonical-document'
import { isCanonicalGarment } from './concept-flags'
import { createStudioHref, type CreateSearch } from './create-search'
import type { CreateStepId } from './create-steps'
import type { GarmentId } from './design-schema'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { createOwnedDesign } from './flp-api/client'
import { canonicalSketchHasWork } from './guest-adopt'
import { documentGarment, untitledTitle } from './my-studio-list'
import { templateForGarment } from './template-manifest'

/**
 * A tap on a garment starts the design without spending a design slot
 * (client review, 17 Dec; `docs/decisions.md`, "lazy creation").
 *
 * The tap opens `/create?garment=X&step=select&fresh=1` as a local draft:
 * nothing is written to the account, the 20-design cap is not touched and
 * the garment can still be changed. The first real change (the same rule as
 * a guest sketch: `canonicalSketchHasWork`) makes the cloud design, once,
 * from the document as it is then; the studio carries on with the same
 * document and undo history and the address becomes `?cloud=`.
 *
 * Exactly once: the create is single-flight, and its request (one mutation
 * key with its document) is kept in this tab's session storage until the
 * server answers, so a reload while it is in flight replays the same
 * request (`resumeDesignStart`), which the server answers with the same
 * design rather than a second one.
 *
 * This file is shared (Foundation). New-design tiles call
 * `startDesignFromGarment`; change the rest only by a small PR.
 */

/** The address a garment tile opens: a fresh draft of that garment, on Garment. */
export function startDesignSearch({ garmentId }: { garmentId: GarmentId }): CreateSearch {
  return { garment: garmentId, step: 'select', fresh: true }
}

export function startDesignHref({ garmentId }: { garmentId: GarmentId }) {
  return createStudioHref(startDesignSearch({ garmentId }))
}

/** A blank document of `garmentId`'s current template, or null for a garment without one. */
export function blankDocumentFor({ garmentId }: { garmentId: string }): CanonicalDocument | null {
  const template = templateForGarment({ garmentId })
  return template ? createEmptyCanonicalDocument({ templateId: template.id }) : null
}

type Navigate = (options: { to: '/create'; search: CreateSearch; replace?: boolean }) => unknown

/**
 * The one way a new-design tile starts a design: the studio is set to a
 * blank draft of `garmentId` (dropping whatever design was open, so its
 * garment can change) and `/create` opens on it. No cloud design is made
 * here; double taps open the same draft.
 */
export function startDesignFromGarment({ garmentId, navigate }: { garmentId: GarmentId; navigate: Navigate }) {
  const blank = blankDocumentFor({ garmentId })

  if (blank) {
    useEditorStore.getState().hydrateCanonical({ document: blank })
  }

  useDesignStart.setState({ status: 'draft', message: null, blocked: false })
  return navigate({ to: '/create', search: startDesignSearch({ garmentId }) })
}

export type DesignStartState = {
  /** `draft`: nothing in the account yet; `creating`: the first change is being saved; `failed`: it couldn't be. */
  status: 'draft' | 'creating' | 'failed'
  /** Why it failed, in words (the 20-design cap, the network). */
  message: string | null
  /** At the 20-design cap: no more tries for this draft until one is deleted and the studio reopened. */
  blocked?: boolean
}

export const useDesignStart = create<DesignStartState>(() => ({ status: 'draft', message: null }))

const PENDING_KEY = 'flv:design-start'

type Pending = { key: string; title: string; document: CanonicalDocument }

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

const sessionStore = (): Storage | null => (typeof sessionStorage === 'undefined' ? null : sessionStorage)

function readPending({ storage }: { storage: Storage | null }): Pending | null {
  try {
    const value = JSON.parse(storage?.getItem(PENDING_KEY) ?? 'null') as Pending | null
    return value && typeof value.key === 'string' && value.document ? value : null
  } catch {
    return null
  }
}

function writePending({ storage, pending }: { storage: Storage | null; pending: Pending | null }) {
  try {
    if (pending) {
      storage?.setItem(PENDING_KEY, JSON.stringify(pending))
    } else {
      storage?.removeItem(PENDING_KEY)
    }
  } catch {
    // Without session storage a reload mid-create just starts the draft again.
  }
}

/** Designs made in place this page load, so opening `?cloud=` for one keeps the studio as it is. */
const madeInPlace = new Set<string>()

/**
 * True once for a design `adoptDesignStart` just made from the open draft:
 * the studio already holds it, so its `?cloud=` must not be loaded over the
 * edits made since.
 */
export function takeMadeInPlace({ designId }: { designId: string }) {
  return madeInPlace.delete(designId)
}

/** Whether the open draft has a real change: the rule a guest sketch is saved by. */
export function draftHasWork() {
  const state = useEditorStore.getState()

  if (state.cloud || !isCanonicalGarment({ garmentId: state.garmentId })) {
    return false
  }

  return canonicalSketchHasWork({ document: getCanonicalDocument() })
}

export type DesignStartResult = { ok: true; designId: string } | { ok: false; message: string }

let inFlight: Promise<DesignStartResult> | null = null

/**
 * Makes the open draft a cloud design, once. Single-flight: a second call
 * while one is in flight gets the same answer. On success the studio keeps
 * its document, undo and tool, now saved to the new design (`attachCloud`);
 * edits made while it was in flight are saved next by autosave.
 */
export function adoptDesignStart({
  storage = sessionStore(),
  createDesign = (request) => createOwnedDesign({ request }),
}: {
  storage?: Storage | null
  createDesign?: (request: { mutationKey: string; title: string; content: CanonicalDocument }) => ReturnType<typeof createOwnedDesign>
} = {}): Promise<DesignStartResult> {
  if (inFlight) {
    return inFlight
  }

  const open = useEditorStore.getState().cloud

  if (open) {
    return Promise.resolve({ ok: true, designId: open.designId })
  }

  const revision = useEditorStore.getState().revision
  const document = getCanonicalDocument()
  const pending: Pending = {
    key: crypto.randomUUID(),
    title: untitledTitle({ garmentId: documentGarment({ document }) }),
    document,
  }
  writePending({ storage, pending })
  useDesignStart.setState({ status: 'creating', message: null })

  inFlight = (async (): Promise<DesignStartResult> => {
    const created = await createDesign({ mutationKey: pending.key, title: pending.title, content: pending.document })

    if (!created.ok) {
      writePending({ storage, pending: null })
      const message =
        created.code === 'quota_exceeded'
          ? created.message
          : `Your design is still here, but it could not be saved to your account yet. ${created.message}`
      useDesignStart.setState({ status: 'failed', message, blocked: created.code === 'quota_exceeded' })

      if (created.code === 'quota_exceeded') {
        void track({ name: 'design_limit_reached', properties: { source: 'new' } })
      }

      return { ok: false, message }
    }

    writePending({ storage, pending: null })
    madeInPlace.add(created.data.designId)
    useEditorStore.getState().attachCloud({
      cloud: {
        designId: created.data.designId,
        headSeq: created.data.seq,
        title: pending.title,
        savedAt: created.data.createdAt,
        savedRevision: revision,
      },
    })
    useDesignStart.setState({ status: 'draft', message: null })
    void track({ name: 'design_created', properties: { garment: documentGarment({ document }), source: 'new' } })
    return { ok: true, designId: created.data.designId }
  })()

  return inFlight.finally(() => {
    inFlight = null
  })
}

/**
 * On a fresh start's address, signed in: a create that was in flight when
 * the page reloaded is sent again with its own key and document, so the
 * server answers with the design it made (or makes it now), never a second
 * one. Null when there was none, or it still failed (the draft opens blank).
 */
export async function resumeDesignStart({
  storage = sessionStore(),
  createDesign = (request) => createOwnedDesign({ request }),
}: {
  storage?: Storage | null
  createDesign?: (request: { mutationKey: string; title: string; content: CanonicalDocument }) => ReturnType<typeof createOwnedDesign>
} = {}): Promise<{ designId: string } | null> {
  const pending = readPending({ storage })

  if (!pending) {
    return null
  }

  const created = await createDesign({ mutationKey: pending.key, title: pending.title, content: pending.document })
  writePending({ storage, pending: null })
  return created.ok ? { designId: created.data.designId } : null
}

/** The step the studio is on, for the address the new design opens at. */
export function currentStep(): CreateStepId {
  return useEditorStore.getState().createStep
}
