import { track } from '../../lib/assumption-events'
import { createEmptyCanonicalDocument } from '../../lib/canonical-document'
import { createOwnedDesign } from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { untitledTitle } from '../../lib/my-studio-list'
import { saveSketch } from '../../lib/sketch/store'
import type { MadeSketch } from './SketchStudio'

/**
 * A new design from a sketch: its garment's empty document with the
 * sketch's pattern, so the studio opens it in Pattern mode and drapes it.
 * The sketch is kept with it in this browser for "Edit the sketch".
 */
export async function createSketchedDesign({ made }: { made: MadeSketch }): Promise<{ ok: true; designId: string } | { ok: false; message: string }> {
  const { result, sketch } = made
  const base = createEmptyCanonicalDocument({ templateId: result.template.id, version: result.template.version })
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
