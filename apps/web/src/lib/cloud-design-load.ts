import { readCanonicalDocument } from './canonical-document.ts'
import { useEditorStore } from './editor-store.ts'
import { getOwnedDesign } from './flp-api/client.ts'
import { resolveTemplate } from './template-manifest.ts'

export type CloudLoadResult =
  | { ok: true }
  | { ok: false; reason: 'missing' | 'unsupported' | 'error' | 'account-changed' }

/**
 * Opens an owned design's head in the studio (A05 #149): strict validation
 * and a template check, then `loadCanonical`, which resets undo. Used on
 * `/create?cloud=` and after a restore (S08 #177). `isCurrent` lets a
 * caller drop a response that arrives after it moved on.
 */
/** Waits between tries when the server or network fails for a moment. */
const RETRY_MS = [500, 1500]

export async function loadCloudDesign({
  designId,
  isCurrent = () => true,
  get = getOwnedDesign,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  undoable = false,
}: {
  designId: string
  isCurrent?: () => boolean
  get?: typeof getOwnedDesign
  wait?: (ms: number) => Promise<unknown>
  /** A restore: one undo step rather than a fresh start (see `loadCanonical`). */
  undoable?: boolean
}): Promise<CloudLoadResult> {
  let result = await get({ designId })

  // A passing failure must not end as "could not open" while the design,
  // and any local copy of it, are fine (Q05 #190).
  for (const ms of RETRY_MS) {
    if (result.ok || (result.code !== 'internal' && result.code !== 'network') || !isCurrent()) {
      break
    }

    await wait(ms)
    result = await get({ designId })
  }

  if (!isCurrent()) {
    return { ok: false, reason: 'account-changed' }
  }

  if (!result.ok) {
    return {
      ok: false,
      reason:
        result.code === 'not_found'
          ? 'missing'
          : result.code === 'account-changed'
            ? 'account-changed'
            : 'error',
    }
  }

  const checked = result.data.head
    ? readCanonicalDocument({ value: result.data.head.content })
    : null

  if (!checked?.ok || !result.data.head) {
    return { ok: false, reason: 'error' }
  }

  if (!resolveTemplate(checked.document.template).ok) {
    return { ok: false, reason: 'unsupported' }
  }

  useEditorStore.getState().loadCanonical({
    document: checked.document,
    cloud: {
      designId: result.data.id,
      headSeq: result.data.head.seq,
      title: result.data.title,
      description: result.data.description,
      savedAt: result.data.head.createdAt,
      ...(result.data.remix ? { remix: result.data.remix } : {}),
    },
    undoable,
  })
  return { ok: true }
}
