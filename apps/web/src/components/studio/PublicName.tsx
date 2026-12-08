import { useEffect, useState } from 'react'

import { COMMUNITY } from '../../lib/community'
import { getProfile, setDisplayName } from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'

/**
 * The name this account shows on published designs (A06 #150). Optional;
 * a published design without one shows no name. The publish panel
 * pre-fills from it.
 */
export function PublicName() {
  const [saved, setSaved] = useState<string | null | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<string | null>(null)

  // A failed read leaves the form disabled (saving blind could overwrite
  // what's there), and says so with a way to try again.
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoadFailed(false)

    void getProfile().then((result) => {
      if (cancelled) {
        return
      }

      if (result.ok) {
          setSaved(result.data.displayName)
          setDraft(result.data.displayName ?? '')
      } else if (result.code !== 'account-changed') {
        setLoadFailed(true)
      }
    })

    return () => {
      cancelled = true
    }
  }, [attempt])

  // Shown, disabled, while the name loads, so the page below doesn't jump.
  const loading = saved === undefined
  const changed = !loading && draft.trim() !== (saved ?? '')

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault()
        setStatus('Saving…')
        const result = await setDisplayName({ displayName: draft.trim() || null })

        if (result.ok) {
          setSaved(result.data.displayName)
          setDraft(result.data.displayName ?? '')
          setStatus(result.data.displayName ? 'Saved' : 'Cleared: published designs show no name')
        } else if (result.code !== 'account-changed') {
          setStatus(failureSentence({ lead: 'Not saved', reason: result.message }))
        }
      }}
    >
      <label className="flex flex-col gap-1 font-body text-xs text-flv-muted">
        Public name, shown on designs you publish{COMMUNITY ? ' and comments you post' : ''}
        <input
          disabled={loading}
          className="min-h-9 w-56 rounded-lg border border-flv-line bg-white px-2 font-body text-sm text-flv-ink"
          value={draft}
          maxLength={40}
          placeholder="No name"
          onChange={(event) => {
            setDraft(event.target.value)
            setStatus(null)
          }}
        />
      </label>
      <button
        type="submit"
        disabled={!changed}
        className="inline-flex min-h-9 items-center rounded-full border border-flv-line bg-white px-3 font-body text-xs font-medium hover:border-flv-ink disabled:opacity-50"
      >
        Save name
      </button>
      <span role="status" aria-live="polite" className="min-h-5 font-body text-xs text-flv-muted">
        {status}
      </span>
      {loadFailed ? (
        <span className="flex basis-full flex-wrap items-center gap-2 font-body text-xs text-flv-accent">
          Your public name couldn’t load.
          <button type="button" className="min-h-9 underline underline-offset-2 hover:text-flv-ink" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </span>
      ) : null}
    </form>
  )
}
