import { useState } from 'react'

import { cn } from '../../lib/cn'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { announce } from '../../lib/studio-announcer'
import { chromeTextClass } from '../../lib/studio-chrome'
import { canUpgradeTemplate, upgradeCopy, upgradeKeepsSize } from '../../lib/template-upgrade'

/**
 * A design saved on an earlier tee (or other garment) keeps opening on it,
 * since saved designs are never quietly remapped. This offers the newest one
 * instead, in one click that Undo takes back: from the early drawn tee
 * (`@1`–`@3`) sizes can shift, from the earlier real tee (`@4` to `@6`) or
 * trousers (`@1`) marks keep their size and place. Its words name the
 * garment (`upgradeCopy`).
 */
export function TemplateUpgradeBanner() {
  const upgradeTemplate = useEditorStore((state) => state.upgradeTemplate)
  // Recomputed whenever the document changes (its revision moves).
  const offer = useEditorStore((state) => {
    void state.document
    return state.cloud !== null && canUpgradeTemplate({ document: getCanonicalDocument() })
  })
  const keepsSize = useEditorStore((state) => {
    void state.document
    return upgradeKeepsSize({ document: getCanonicalDocument() })
  })
  const templateId = useEditorStore((state) => {
    void state.document
    return getCanonicalDocument().template.id
  })
  const [dismissed, setDismissed] = useState(false)

  if (!offer || dismissed) {
    return null
  }

  const copy = upgradeCopy({ templateId, keepsSize })

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 font-body text-sm text-flv-ink">
      <span>{copy.offer}</span>
      <button
        type="button"
        className={cn('min-h-9 text-flv-accent underline underline-offset-2', chromeTextClass())}
        onClick={() => {
          if (upgradeTemplate()) {
            announce({ message: copy.done })
          }
        }}
      >
        {copy.button}
      </button>
      <button
        type="button"
        className={cn('min-h-9 text-flv-muted underline-offset-2 hover:underline', chromeTextClass())}
        onClick={() => setDismissed(true)}
      >
        Not now
      </button>
    </div>
  )
}
