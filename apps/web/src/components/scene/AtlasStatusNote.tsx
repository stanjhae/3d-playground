import { useEffect, useState } from 'react'

import { ATLAS_LOADING_NOTE_DELAY_MS, atlasBuildState, atlasNoteMessage, useAtlasBuild } from '../../lib/atlas-status'
import { useEditorStore } from '../../lib/editor-store'

/** Says when the 3D view isn't the whole design yet (R01 #164). */
export function AtlasStatusNote() {
  const build = useAtlasBuild((state) => state.build)
  const document = useEditorStore((state) => state.document)
  const revision = useEditorStore((state) => state.revision)
  const state = build ? atlasBuildState({ build, document, revision }) : 'ready'
  const [showLoading, setShowLoading] = useState(false)

  useEffect(() => {
    if (state !== 'loading') {
      setShowLoading(false)
      return
    }

    const timer = setTimeout(() => setShowLoading(true), ATLAS_LOADING_NOTE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [state])

  const message = atlasNoteMessage({ state, showLoading })

  return message ? (
    <p
      role="status"
      data-atlas-note
      // Below the controls along the stage's top (the Flat / 3D switch on a
      // phone, "Hide flat sides" at lg), never over them (client clip 4).
      className="pointer-events-none absolute top-16 left-3 z-10 max-w-[55%] border border-flv-line bg-flv-paper px-3 py-2 font-body text-xs text-flv-ink lg:top-14"
    >
      {message}
    </p>
  ) : null
}
