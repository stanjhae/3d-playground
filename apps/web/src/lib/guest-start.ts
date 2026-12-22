import { createEmptyCanonicalDocument } from './canonical-document'
import type { CreateSearch } from './create-search'
import { type EditorDraft, loadDraft, saveDraft } from './design-draft'
import type { GarmentId } from './design-schema'
import { useEditorStore } from './editor-store'
import { canonicalSketchHasWork } from './guest-adopt'
import { currentGuestDraft } from './guest-draft'
import { templateForGarment } from './template-manifest'

/**
 * A signed-out visitor starts where an account does: on the garment tiles
 * (beta audit, 22 Dec: Start creating dropped a guest on a tee, in Draw,
 * past Garment, Colour & fabric and Patterns; client review, 17 Dec: one
 * starting point). A guest has one design, kept on this device, so the tiles
 * offer it back first and ask before a new garment replaces it.
 */

/** Whether a draft holds anything a person made: marks, a colour, a cut, a trim. */
export function draftHasWork({ draft }: { draft: EditorDraft | null }) {
  if (!draft) {
    return false
  }

  if (draft.canonical) {
    try {
      return canonicalSketchHasWork({ document: draft.canonical })
    } catch {
      // A template this build no longer knows: theirs all the same.
      return true
    }
  }

  // An older draft, from before the canonical document was kept.
  return draft.document.layers.length > 0
}

/** Whether this device holds a guest design with work on it. Never throws. */
export async function guestDraftHasWork({ load = loadDraft }: { load?: typeof loadDraft } = {}) {
  try {
    return draftHasWork({ draft: await load() })
  } catch {
    return false
  }
}

/** Where a guest's tile opens: Garment, the first step. No garment in the address: the draft is the design. */
export const GUEST_START_SEARCH: CreateSearch = { step: 'select' }

type Navigate = (options: { to: '/create'; search: CreateSearch }) => unknown

/**
 * A guest's tap on a garment tile: the studio is set to a blank `garmentId`
 * and that becomes the device's draft before the studio opens, so the
 * studio's own "open the draft" finds this garment and not the last one.
 */
export async function startGuestDesign({
  garmentId,
  navigate,
  save = saveDraft,
}: {
  garmentId: GarmentId
  navigate: Navigate
  save?: typeof saveDraft
}) {
  const template = templateForGarment({ garmentId })

  if (template) {
    useEditorStore.getState().hydrateCanonical({ document: createEmptyCanonicalDocument({ templateId: template.id }) })
  }

  // Without storage (private mode) the studio still opens on what is in memory.
  await save(currentGuestDraft()).catch(() => null)
  return navigate({ to: '/create', search: GUEST_START_SEARCH })
}
