import type { CanonicalDocument } from './canonical-document'
import { createEmptyCanonicalDocument } from './canonical-document'
import { clearDraft, loadDraft } from './design-draft'
import type { CreateStepId } from './create-steps'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { createOwnedDesign } from './flp-api/client'
import { restoreGuestDraft } from './guest-draft'
import { documentGarment, untitledTitle } from './my-studio-list'
import { track } from './assumption-events'

const ADOPT_KEY = 'flv:guest-adopt-key'

let adoptFailure: string | null = null

/** Shown once if signing in could not save the guest sketch. */
export function takeGuestAdoptFailure() {
  const message = adoptFailure
  adoptFailure = null
  return message
}

function sameJson({ left, right }: { left: unknown; right: unknown }) {
  return JSON.stringify(left) === JSON.stringify(right)
}

/**
 * True when the garment itself is no longer the blank one its template starts
 * as. The figure, the backdrop and the colourways are how a design is shown,
 * not the design, so on their own they don't count: a saved design takes one
 * of the account's places, and picking a backdrop should not use one up.
 */
export function canonicalSketchHasWork({ document }: { document: CanonicalDocument }) {
  const empty = createEmptyCanonicalDocument({ templateId: document.template.id })

  return (
    !sameJson({ left: document.base, right: empty.base }) ||
    !sameJson({ left: document.panels, right: empty.panels }) ||
    !sameJson({ left: document.shape ?? null, right: empty.shape ?? null }) ||
    // Re-cut from a sketch (or in Pattern): the cut is the work, with nothing on the cloth yet.
    !sameJson({ left: document.pattern ?? null, right: empty.pattern ?? null }) ||
    // A pocket, button or collar added, or one a jacket starts with changed or taken off.
    !sameJson({ left: document.trims ?? null, right: empty.trims ?? null })
  )
}

/**
 * Which sketch to save: the one still open, else the copy on this device.
 * An open cloud design is already the account's, not a guest sketch: after
 * editing one, Create must offer a new design, not save a copy of it.
 */
export function guestSketchSource({
  memoryIsCloud,
  memoryHasWork,
  draftHasWork,
}: {
  memoryIsCloud: boolean
  memoryHasWork: boolean
  draftHasWork: boolean
}): 'memory' | 'draft' | 'none' {
  if (memoryHasWork && !memoryIsCloud) {
    return 'memory'
  }

  return draftHasWork ? 'draft' : 'none'
}

function adoptKey({ storage }: { storage: Pick<Storage, 'getItem' | 'setItem'> | null }) {
  const existing = storage?.getItem(ADOPT_KEY)

  if (existing) {
    return existing
  }

  const key = crypto.randomUUID()
  storage?.setItem(ADOPT_KEY, key)
  return key
}

export type GuestAdoptResult =
  | { action: 'studio' }
  | { action: 'cloud'; designId: string; step: CreateStepId }
  | { action: 'stay'; message: string }

/**
 * A signed-in return to /create with no cloud design. The open sketch, or
 * the guest draft, becomes an owned design. A blank visit starts a new one
 * in My Studio. A failed save stays here so the sketch is not discarded.
 */
export async function adoptGuestSketch({
  step = 'design',
  storage = typeof sessionStorage === 'undefined' ? null : sessionStorage,
}: {
  step?: CreateStepId
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
} = {}): Promise<GuestAdoptResult> {
  const memory = getCanonicalDocument()
  const source = guestSketchSource({
    memoryIsCloud: useEditorStore.getState().cloud !== null,
    memoryHasWork: canonicalSketchHasWork({ document: memory }),
    draftHasWork: false,
  })
  let document = source === 'memory' ? memory : null

  if (!document) {
    const draft = await loadDraft()

    if (draft) {
      // As the studio reopens it: the canonical document, not the v1 import
      // that kept a hoodie's colour only and pinned a tee to the code-built one.
      restoreGuestDraft({ draft })
      const restored = getCanonicalDocument()

      if (canonicalSketchHasWork({ document: restored })) {
        document = restored
      }
    }
  }

  if (!document) {
    return { action: 'studio' }
  }

  const created = await createOwnedDesign({
    request: {
      mutationKey: adoptKey({ storage }),
      title: untitledTitle({ garmentId: documentGarment({ document }) }),
      content: document,
    },
  })

  if (!created.ok) {
    const message = `Your sketch is still on this device. It could not be saved to your account. ${created.message}`
    adoptFailure = message
    return { action: 'stay', message }
  }

  storage?.removeItem(ADOPT_KEY)
  await clearDraft()
  // The signed-out sketch is now a design in the account: the core funnel's
  // `design_created`, like every other way one is made (docs/analytics.md).
  void track({ name: 'design_created', properties: { garment: documentGarment({ document }), source: 'guest' } })
  return { action: 'cloud', designId: created.data.designId, step }
}
