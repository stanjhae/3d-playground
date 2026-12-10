import { isCanonicalGarment } from './concept-flags'
import type { EditorDraft } from './design-draft'
import { getAssetSources, getCanonicalDocument, useEditorStore } from './editor-store'
import type { LandingHandoff } from './landing-handoff'
import { convertLegacyDesign } from './legacy-import'
import { initialStudioDocument } from './studio-create'
import { upgradeToCurrentTemplate } from './template-upgrade'

/**
 * The guest draft to keep for what the studio has open: the projection the
 * studio draws, and on a garment with a template the canonical document
 * itself, which is what a reload opens (`restoreGuestDraft`).
 */
export function currentGuestDraft(): EditorDraft {
  const state = useEditorStore.getState()

  if (!isCanonicalGarment({ garmentId: state.garmentId })) {
    return { garmentId: state.garmentId, document: state.document }
  }

  return {
    garmentId: state.garmentId,
    document: state.document,
    canonical: getCanonicalDocument(),
    assetSources: { ...getAssetSources() },
  }
}

/**
 * Opens the guest's own draft as it was left. A draft with its canonical
 * document opens as a cloud design does: same garment, same template, same
 * marks, no notes (tech audit, 10 Dec, P0-1/2). An older draft (only the
 * projection) opens as best it can: a tee converts and moves onto the real
 * tee; another garment with a template keeps its colour. Neither says it was
 * "imported": it is the visitor's own work.
 */
export function restoreGuestDraft({ draft }: { draft: EditorDraft }) {
  const store = useEditorStore.getState()

  if (draft.canonical && store.hydrateCanonical({ document: draft.canonical, assetSources: draft.assetSources })) {
    return
  }

  if (draft.garmentId === 'tee') {
    const converted = convertLegacyDesign({ value: { ...draft.document, garmentId: 'tee' } })
    const upgraded = converted.ok ? upgradeToCurrentTemplate({ document: converted.document }) : null

    if (
      converted.ok &&
      upgraded?.ok &&
      store.hydrateCanonical({
        document: upgraded.document,
        assetSources: Object.fromEntries(converted.pendingAssets.map((asset) => [asset.assetId, asset.src])),
      })
    ) {
      return
    }
  }

  store.hydrateDocument({ document: draft.document, garmentId: draft.garmentId })

  if (isCanonicalGarment({ garmentId: draft.garmentId })) {
    useEditorStore.setState({ importNotes: [] })
  }
}

/**
 * Opens the landing's sketch in a guest studio on the same tee a new design
 * gets (the current template), as My Studio does for a signed-in visitor
 * (`initialStudioDocument`): it used to go through the v1 import and open on
 * the first, code-built tee (beginner audit, 10 Dec, P0-1).
 */
export function openLandingHandoff({ handoff }: { handoff: LandingHandoff }) {
  const { document, fromLanding, pendingAssets } = initialStudioDocument({ handoff })

  if (!fromLanding) {
    return false
  }

  return useEditorStore.getState().hydrateCanonical({
    document,
    assetSources: Object.fromEntries(pendingAssets.map((asset) => [asset.assetId, asset.src])),
  })
}
