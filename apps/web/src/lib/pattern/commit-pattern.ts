import { track } from '../assumption-events'
import { getCanonicalDocument, useEditorStore } from '../editor-store'
import { patternEditAction } from '../studio-analytics'
import { checkEdit } from './editor-model'
import type { CanonicalPattern } from './pattern-document'

/**
 * Commits a pattern edit as one undo step if it can still be sewn; else
 * changes nothing and says why. Cloth may grow past its print frame (prints
 * stop at the frame's edge), so only whether it can be sewn decides.
 */
export function commitPattern({ next, what }: { next: CanonicalPattern; what: string }): { ok: true; changed: boolean } | { ok: false; messages: string[] } {
  const check = checkEdit({ pattern: next })

  if (!check.ok) {
    void track({ name: 'pattern_edit_refused', properties: { action: patternEditAction({ what }) } })
    return { ok: false, messages: check.messages }
  }

  if (JSON.stringify(next) === JSON.stringify(getCanonicalDocument().pattern)) {
    return { ok: true, changed: false }
  }

  useEditorStore.getState().setPattern({ pattern: next })
  void track({ name: 'pattern_edit', properties: { action: patternEditAction({ what }) } })
  return { ok: true, changed: true }
}
