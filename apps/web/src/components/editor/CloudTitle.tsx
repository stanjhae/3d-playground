import { useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { updateDesign } from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'

/**
 * Renames the open cloud design: shown at once, put back if the server
 * refuses. Null when done (or nothing changed); otherwise what went wrong.
 * The name field and the command palette both use it.
 */
export async function renameOpenDesign({ title }: { title: string }) {
  const cloud = useEditorStore.getState().cloud
  const next = title.trim()

  if (!cloud || !next || next === cloud.title) {
    return null
  }

  const { designId, title: current } = cloud
  useEditorStore.getState().setCloudTitle({ title: next })
  const result = await updateDesign({ designId, request: { title: next } })

  if (!result.ok && result.code !== 'account-changed') {
    if (useEditorStore.getState().cloud?.designId === designId) {
      useEditorStore.getState().setCloudTitle({ title: current })
    }
    return failureSentence({ lead: 'Not renamed', reason: result.message })
  }

  return null
}

/**
 * The open cloud design's name, renamable in place (A06 #150). A rename is
 * design metadata: it adds no version and does not touch the canvas.
 */
export function CloudTitle({ compact = false }: { compact?: boolean } = {}) {
  const cloud = useEditorStore((state) => state.cloud)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!cloud) {
    return null
  }

  const current = cloud.title

  async function commit(value: string) {
    setDraft(null)

    if (!value.trim() || value.trim() === current) {
      return
    }

    setError(await renameOpenDesign({ title: value }))
  }

  return (
    // A floor in the bar: on a phone's Design view it shrank to nothing beside the save state (MVP pass, 8 Dec).
    // Lower on a phone (header overlap, 12 Dec), so the row fits at 360 px; a long name ends in an ellipsis.
    <div className={cn('flex flex-col gap-1', { 'min-w-12 shrink sm:min-w-[5.5rem]': compact })}>
      <label className="sr-only" htmlFor="cloud-title">
        Design name
      </label>
      <input
        id="cloud-title"
        className={cn(
          'min-h-9 w-full border border-transparent bg-transparent px-1 font-display hover:border-flv-line focus:border-flv-accent',
          compact ? 'max-w-[14rem] truncate rounded-md text-base' : 'max-w-xs text-lg',
        )}
        value={draft ?? current}
        maxLength={80}
        onFocus={() => setDraft(current)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => void commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            // Handled here: the studio's Esc (deselect) skips a handled key.
            event.preventDefault()
            setDraft(current)
            requestAnimationFrame(() => event.currentTarget?.blur())
          }
        }}
      />
      {error ? (
        <p role="alert" className="font-body text-xs text-flv-accent">
          {error}
        </p>
      ) : null}
      {/* In the studio bar the name stands alone; the note is on Preview & Publish. */}
      {compact ? null : <CloudDescription />}
    </div>
  )
}

const DESCRIPTION_LIMIT = 500

/** A note about the design, for its owner; metadata, like the name. */
export function CloudDescription() {
  const cloud = useEditorStore((state) => state.cloud)
  const setCloudDescription = useEditorStore((state) => state.setCloudDescription)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!cloud) {
    return null
  }

  const { designId, description: current = '' } = cloud
  const value = draft ?? current

  async function commit() {
    const next = value.trim()
    setDraft(null)

    if (next === current) {
      return
    }

    setCloudDescription({ description: next })
    const result = await updateDesign({ designId, request: { description: next } })

    if (!result.ok && result.code !== 'account-changed') {
      setCloudDescription({ description: current })
      setError(failureSentence({ lead: 'Description not saved', reason: result.message }))
    } else {
      setError(null)
    }
  }

  return (
    <div className="flex max-w-xs flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        className="min-h-6 w-fit px-1 text-left font-body text-xs text-flv-muted underline-offset-2 hover:text-flv-accent hover:underline"
        onClick={() => setOpen(!open)}
      >
        {current ? 'Description' : 'Add a description'}
      </button>
      {open ? (
        <>
          <label className="sr-only" htmlFor="cloud-description">
            Design description
          </label>
          <textarea
            id="cloud-description"
            rows={3}
            maxLength={DESCRIPTION_LIMIT}
            aria-describedby="cloud-description-count"
            className="w-full border border-flv-line bg-flv-paper px-2 py-1 font-body text-xs text-flv-ink"
            value={value}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void commit()}
          />
          <p id="cloud-description-count" className="font-body text-xs text-flv-muted">
            {value.length} of {DESCRIPTION_LIMIT}. Private to you, and saved when you click away.
          </p>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="font-body text-xs text-flv-accent">
          {error}
        </p>
      ) : null}
    </div>
  )
}
