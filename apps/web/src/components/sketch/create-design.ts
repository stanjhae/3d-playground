import { track } from '../../lib/assumption-events'
import { type CanonicalDocument, createEmptyCanonicalDocument, validateCanonicalDocument } from '../../lib/canonical-document'
import { createOwnedDesign } from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { untitledTitle } from '../../lib/my-studio-list'
import { saveSketch } from '../../lib/sketch/store'
import type { MadeSketch } from './SketchEditor'

/**
 * "Work on a copy" (the late-edit guard, client 18 Dec): the new garment's
 * document with the old design's colour and its prints, text and graphics
 * on the sides the new garment has by the same name (front, back, the
 * sleeves). Sides it doesn't have are left behind; the old design keeps
 * everything. Falls back to the colour alone if the carried prints don't
 * pass the document's own checks.
 */
export function carriedDocument({ base, from }: { base: CanonicalDocument; from: CanonicalDocument }): CanonicalDocument {
  const panels = Object.fromEntries(Object.entries(base.panels).map(([id, panel]) => [id, from.panels[id] ? { layers: structuredClone(from.panels[id].layers) } : panel]))
  const carried: CanonicalDocument = { ...base, base: structuredClone(from.base), panels }

  if (validateCanonicalDocument({ value: carried }).ok) {
    return carried
  }

  const coloured: CanonicalDocument = { ...base, base: structuredClone(from.base) }
  return validateCanonicalDocument({ value: coloured }).ok ? coloured : base
}

/** Prints, text and graphics a copy would leave behind: on sides the new garment doesn't have. */
export function layersLeftBehind({ base, from }: { base: CanonicalDocument; from: CanonicalDocument }) {
  return Object.entries(from.panels).reduce((sum, [id, panel]) => sum + (base.panels[id] ? 0 : panel.layers.length), 0)
}

/**
 * A new design from a sketch: its garment's empty document with the
 * sketch's pattern, so the studio opens it in Pattern mode and drapes it
 * (with "Work on a copy", the old design's prints carried, `made.copyOf`).
 * The sketch is kept with it in this browser for "Edit sketch".
 */
export async function createSketchedDesign({ made }: { made: MadeSketch }): Promise<{ ok: true; designId: string } | { ok: false; message: string }> {
  const { result, sketch } = made
  const empty = createEmptyCanonicalDocument({ templateId: result.template.id, version: result.template.version })
  const base = made.choice === 'copy' && made.copyOf ? carriedDocument({ base: empty, from: made.copyOf }) : empty
  const created = await createOwnedDesign({
    request: { mutationKey: crypto.randomUUID(), title: untitledTitle({ garmentId: result.garmentId }), content: { ...base, pattern: result.pattern } },
  })

  if (!created.ok) {
    return {
      ok: false,
      message: created.code === 'quota_exceeded' ? created.message : failureSentence({ lead: 'Your design was not created', reason: created.message }),
    }
  }

  saveSketch({ designId: created.data.designId, sketch })
  void track({ name: 'design_created', properties: { garment: result.garmentId, source: 'sketch' } })
  return { ok: true, designId: created.data.designId }
}
