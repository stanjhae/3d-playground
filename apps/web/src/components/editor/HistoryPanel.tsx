import { useEffect, useRef, useState } from 'react'

import { readCanonicalDocument } from '../../lib/canonical-document'
import { loadCloudDesign } from '../../lib/cloud-design-load'
import { cn } from '../../lib/cn'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import {
  getDesignVersion,
  listDesignVersions,
  nameDesignVersion,
  restoreDesignVersion,
} from '../../lib/flp-api/client'
import { MAX_CHECKPOINT_LABEL } from '../../lib/flp-api/contract'
import {
  EMPTY_HISTORY,
  type HistoryList,
  type VersionPreview,
  checkCheckpointName,
  checkVersionName,
  mergeHistoryPage,
  previewVersion,
  renameInHistory,
  restoreFromHistory,
  versionRow,
} from '../../lib/version-history'
import {
  chromeKickerClass,
  chromeMutedClass,
  chromeTextClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { useCloudSaveStore } from './CloudSave'

const action =
  'min-h-11 text-flv-muted hover:text-flv-accent disabled:opacity-40 disabled:hover:text-flv-muted'

/**
 * Cloud history for the open owned design (S07 #176, S08 #177): versions
 * newest first with "Load more", a read-only preview, named checkpoints
 * and restore as a new version. Hidden outside `/create?cloud=`.
 */
export function HistoryPanel() {
  const cloud = useEditorStore((state) => state.cloud)
  const controller = useCloudSaveStore((store) => store.controller)
  const saveStatus = useCloudSaveStore((store) => store.state?.status ?? null)
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<HistoryList>(EMPTY_HISTORY)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<
    { seq: number; status: 'loading' } | { seq: number; status: 'ready'; preview: VersionPreview } | null
  >(null)
  const [naming, setNaming] = useState<string | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<{ seq: number; saveFirst: boolean } | null>(null)
  // Naming a saved version in place ("Before the big print").
  const [renaming, setRenaming] = useState<{ seq: number; value: string; error: string | null; busy: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const restoreKey = useRef<string | null>(null)
  const panel = useRef<HTMLElement | null>(null)
  const designId = cloud?.designId ?? null

  async function loadPage({ append }: { append: boolean }) {
    if (!designId) {
      return
    }

    setLoading(true)
    setError(null)
    const result = await listDesignVersions({
      designId,
      before: append ? list.nextBefore : null,
    })
    setLoading(false)

    if (useEditorStore.getState().cloud?.designId !== designId) {
      return
    }

    if (!result.ok) {
      setError(result.code === 'account-changed' ? null : 'History could not load.')
      return
    }

    setList((current) => mergeHistoryPage({ list: current, page: result.data, append }))
  }

  useEffect(() => {
    setList(EMPTY_HISTORY)
    setPreview(null)
    setRestoring(null)
    setNaming(null)
    setRenaming(null)
    setNotice(null)

    if (open && designId) {
      void loadPage({ append: false })
    }
    // Reload the first page when the panel opens or the design changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only those two
  }, [open, designId])

  if (!cloud) {
    return null
  }

  const headSeq = cloud.headSeq
  const unsaved = saveStatus !== null && saveStatus !== 'saved'
  const newer = list.versions.length > 0 && (list.versions[0]?.seq ?? 0) < headSeq

  async function showPreview({ seq }: { seq: number }) {
    if (!designId) {
      return
    }

    if (preview?.seq === seq) {
      setPreview(null)
      return
    }

    setPreview({ seq, status: 'loading' })
    const result = await getDesignVersion({ designId, seq })
    const checked = result.ok ? readCanonicalDocument({ value: result.data.content }) : null

    if (!checked?.ok) {
      setPreview(null)
      setError(`Version ${seq} could not be previewed.`)
      return
    }

    setPreview((current) =>
      current?.seq === seq ? { seq, status: 'ready', preview: previewVersion({ document: checked.document }) } : current,
    )
  }

  async function saveCheckpoint() {
    const checked = checkCheckpointName({ name: naming ?? '' })

    if (!checked.ok) {
      setNameError(checked.message)
      return
    }

    if (!controller) {
      return
    }

    setBusy(true)
    const result = await controller.checkpoint({
      label: checked.label,
      revision: useEditorStore.getState().revision,
      document: getCanonicalDocument(),
    })
    setBusy(false)

    if (!result.ok) {
      setNameError(result.message)
      return
    }

    setNaming(null)
    setNameError(null)
    setNotice(`Saved checkpoint “${checked.label}” as v${result.data.seq}.`)
    void loadPage({ append: false })
  }

  async function saveVersionName() {
    if (!renaming || !designId) {
      return
    }

    const checked = checkVersionName({ name: renaming.value })

    if (!checked.ok) {
      setRenaming({ ...renaming, error: checked.message })
      return
    }

    const { seq } = renaming
    setRenaming({ ...renaming, busy: true, error: null })
    const result = await nameDesignVersion({ designId, seq, label: checked.label })

    if (!result.ok) {
      setRenaming((current) =>
        current?.seq === seq
          ? { ...current, busy: false, error: result.code === 'account-changed' ? null : `Not named. ${result.message}` }
          : current,
      )
      return
    }

    setList((current) => renameInHistory({ list: current, seq, label: result.data.label }))
    setRenaming(null)
    setNotice(result.data.label ? `Named v${seq} “${result.data.label}”.` : `Took the name off v${seq}.`)
  }

  async function confirmRestore() {
    if (!restoring || !controller || !designId) {
      return
    }

    restoreKey.current ??= crypto.randomUUID()
    setBusy(true)
    setError(null)
    const outcome = await restoreFromHistory({
      fromSeq: restoring.seq,
      saveFirst: restoring.saveFirst,
      controller,
      mutationKey: restoreKey.current,
      restore: (request) => restoreDesignVersion({ designId, request }),
      // One undo step, so Undo brings back what was there before.
      reload: async () => (await loadCloudDesign({ designId, undoable: true })).ok,
    })
    setBusy(false)

    if (!outcome.ok) {
      setError(outcome.message)

      if (outcome.step === 'restore') {
        // The head moved or the request failed; a new attempt gets a new key.
        restoreKey.current = null
      }
      return
    }

    restoreKey.current = null
    setRestoring(null)
    setPreview(null)
    setNotice(
      outcome.reloaded
        ? `Restored v${outcome.version.restoredFromSeq} as v${outcome.version.seq}. Undo brings back what you had. Your published look is unchanged.`
        : `Restored as v${outcome.version.seq}. Reload the page to open it.`,
    )
    void loadPage({ append: false })
  }

  return (
    <aside ref={panel} className={railFrameClass()} aria-label="Version history">
      <div className="flex items-center justify-between gap-2">
        <p className={chromeKickerClass()}>History</p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            const opening = !open
            setOpen(opening)

            // The Layers & history dock is short (at most 30% of the column,
            // 5 Dec): bring the opened history up into it, or the versions
            // open out of sight below Layers.
            if (opening) {
              requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'start' }))
            }
          }}
          className={cn(action, chromeTextClass())}
        >
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open ? (
        <>
          <p className={chromeMutedClass()}>
            Keeps the 100 latest autosaves. Named, restored and published versions stay.
          </p>
          {naming === null ? (
            <button
              type="button"
              disabled={busy || saveStatus === 'conflict'}
              onClick={() => {
                setNaming('')
                setNameError(null)
              }}
              className={cn(action, 'self-start', chromeTextClass())}
            >
              Save checkpoint
            </button>
          ) : (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void saveCheckpoint()
              }}
            >
              <label className={chromeMutedClass()} htmlFor="checkpoint-name">
                Checkpoint name
              </label>
              <input
                id="checkpoint-name"
                autoFocus
                value={naming}
                maxLength={MAX_CHECKPOINT_LABEL + 20}
                onChange={(event) => {
                  setNaming(event.target.value)
                  setNameError(null)
                }}
                aria-invalid={nameError !== null}
                aria-describedby={nameError ? 'checkpoint-name-error' : undefined}
                className="min-h-11 border border-flv-line bg-transparent px-2 font-body text-sm text-flv-ink"
              />
              {nameError ? (
                <p id="checkpoint-name-error" role="alert" className="font-body text-xs text-flv-accent">
                  {nameError}
                </p>
              ) : null}
              <div className="flex gap-3">
                <button type="submit" disabled={busy} className={cn(action, chromeTextClass())}>
                  {busy ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setNaming(null)}
                  className={cn(action, chromeTextClass())}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {notice ? (
            <p role="status" className="font-body text-xs text-flv-muted">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="font-body text-xs text-flv-accent">
              {error}
            </p>
          ) : null}
          {newer ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadPage({ append: false })}
              className={cn(action, 'self-start', chromeTextClass())}
            >
              Show latest
            </button>
          ) : null}
          <ol className="flex flex-col gap-1">
            {list.versions.map((version) => {
              const row = versionRow({ version, headSeq, publishedSeq: list.publishedSeq })
              const previewing = preview?.seq === row.seq

              return (
                <li key={row.seq} data-version={row.seq} className="flex flex-col gap-1 border-t border-flv-line pt-1">
                  <div className="flex items-start gap-2">
                    {designId ? <VersionThumb designId={designId} seq={row.seq} /> : null}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className={cn('min-w-0 truncate', chromeTextClass())}>
                        {row.title ? `v${row.seq} · ${row.title}` : `v${row.seq}`}
                      </span>
                      <span className={chromeMutedClass()}>
                        {row.kind} ·{' '}
                        <time dateTime={version.createdAt} title={new Date(version.createdAt).toLocaleString()}>
                          {row.when}
                        </time>
                      </span>
                      {row.badges.length > 0 ? (
                        <p className="font-body text-[0.65rem] tracking-[0.12em] text-flv-accent uppercase">
                          {row.badges.join(' · ')}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {renaming?.seq === row.seq ? (
                    <form
                      className="flex flex-col gap-1"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void saveVersionName()
                      }}
                    >
                      <label className={chromeMutedClass()} htmlFor={`version-name-${row.seq}`}>
                        Name for v{row.seq}
                      </label>
                      <input
                        id={`version-name-${row.seq}`}
                        autoFocus
                        value={renaming.value}
                        maxLength={MAX_CHECKPOINT_LABEL + 20}
                        placeholder="Before the big print"
                        onChange={(event) => setRenaming({ ...renaming, value: event.target.value, error: null })}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            // Handled here: the studio's Esc (deselect) skips a handled key.
                            event.preventDefault()
                            setRenaming(null)
                          }
                        }}
                        aria-invalid={renaming.error !== null}
                        aria-describedby={renaming.error ? `version-name-${row.seq}-error` : undefined}
                        className="min-h-11 border border-flv-line bg-transparent px-2 font-body text-sm text-flv-ink"
                      />
                      {renaming.error ? (
                        <p id={`version-name-${row.seq}-error`} role="alert" className="font-body text-xs text-flv-accent">
                          {renaming.error}
                        </p>
                      ) : null}
                      <div className="flex gap-3">
                        <button type="submit" disabled={renaming.busy} className={cn(action, chromeTextClass())}>
                          {renaming.busy ? 'Saving…' : 'Save name'}
                        </button>
                        <button
                          type="button"
                          disabled={renaming.busy}
                          onClick={() => setRenaming(null)}
                          className={cn(action, chromeTextClass())}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : null}
                  <div className="flex flex-wrap gap-x-3">
                    <button
                      type="button"
                      aria-label={`${version.label ? 'Rename' : 'Name'} v${row.seq}`}
                      onClick={() => setRenaming({ seq: row.seq, value: version.label ?? '', error: null, busy: false })}
                      className={cn(action, chromeTextClass())}
                    >
                      {version.label ? 'Rename' : 'Name'}
                    </button>
                    <button
                      type="button"
                      aria-expanded={previewing}
                      onClick={() => void showPreview({ seq: row.seq })}
                      className={cn(action, chromeTextClass())}
                    >
                      {previewing ? 'Close preview' : 'Preview'}
                    </button>
                    {row.canRestore ? (
                      <button
                        type="button"
                        disabled={busy || saveStatus === 'conflict'}
                        onClick={() => {
                          restoreKey.current = null
                          setError(null)
                          setRestoring({ seq: row.seq, saveFirst: true })
                        }}
                        className={cn(action, chromeTextClass())}
                      >
                        Restore
                      </button>
                    ) : null}
                  </div>
                  {previewing ? <PreviewBlock preview={preview} /> : null}
                  {restoring?.seq === row.seq ? (
                    <div
                      role="dialog"
                      aria-label={`Restore version ${row.seq}`}
                      className="flex flex-col gap-2 border border-flv-line p-2"
                    >
                      <p className="font-body text-sm text-flv-ink">
                        Restore v{row.seq} as a new version? Earlier versions stay in history, and your
                        published look does not change until you republish.
                      </p>
                      {unsaved ? (
                        <label className="flex items-center gap-2 font-body text-sm text-flv-ink">
                          <input
                            type="checkbox"
                            checked={restoring.saveFirst}
                            onChange={(event) =>
                              setRestoring({ seq: row.seq, saveFirst: event.target.checked })
                            }
                          />
                          Save current work first
                        </label>
                      ) : (
                        <p className={chromeMutedClass()}>Your current work is saved.</p>
                      )}
                      {unsaved && !restoring.saveFirst ? (
                        <p className="font-body text-xs text-flv-accent">Unsaved changes will be discarded.</p>
                      ) : null}
                      <div className="flex gap-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void confirmRestore()}
                          className={cn(action, chromeTextClass())}
                        >
                          {busy ? 'Restoring…' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRestoring(null)}
                          className={cn(action, chromeTextClass())}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>
          {loading ? <p className={chromeMutedClass()}>Loading history…</p> : null}
          {!loading && list.nextBefore !== null ? (
            <button
              type="button"
              onClick={() => void loadPage({ append: true })}
              className={cn(action, 'self-start', chromeTextClass())}
            >
              Load more
            </button>
          ) : null}
        </>
      ) : null}
    </aside>
  )
}

/**
 * A saved version's flat front, drawn in the browser from its stored
 * document when the row comes near the screen. The drawing code loads on
 * first use, so the studio doesn't carry it until history is open.
 */
function VersionThumb({ designId, seq }: { designId: string; seq: number }) {
  const frame = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    const element = frame.current

    if (!element) {
      return
    }

    let cancelled = false
    const start = () => {
      void import('../../lib/design-thumbnail')
        .then(({ versionThumbnail }) => versionThumbnail({ designId, seq }))
        .then((thumbnail) => {
          if (!cancelled) {
            setSrc(thumbnail?.src ?? null)
          }
        })
        .catch(() => undefined)
    }

    // Already on screen: start now. An observer's first report waits for a
    // rendered frame, which a page drawn in the background may not get.
    const box = element.getBoundingClientRect()
    const onScreen = box.bottom > -120 && box.top < window.innerHeight + 120

    if (onScreen || typeof IntersectionObserver === 'undefined') {
      start()
      return () => {
        cancelled = true
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect()
          start()
        }
      },
      { rootMargin: '120px' },
    )
    observer.observe(element)

    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [designId, seq])

  return (
    <div
      ref={frame}
      aria-hidden
      data-version-thumbnail={src ? 'still' : 'placeholder'}
      className="flex h-13 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-flv-soft"
    >
      {src ? <img src={src} alt="" decoding="async" className="h-[92%] w-auto object-contain" /> : null}
    </div>
  )
}

function PreviewBlock({
  preview,
}: {
  preview: { status: 'loading' } | { status: 'ready'; preview: VersionPreview } | null
}) {
  if (!preview || preview.status === 'loading') {
    return <p className={chromeMutedClass()}>Loading preview…</p>
  }

  const { base, panels, layerCount } = preview.preview

  return (
    <div className="flex flex-col gap-1 bg-flv-paper/60 p-2" aria-label="Read-only preview">
      <p className={chromeMutedClass()}>Read-only preview · not your draft</p>
      <p className="flex items-center gap-2 font-body text-xs text-flv-ink">
        {base.colors.map((color) => (
          <span key={color} aria-hidden className="size-4 border border-flv-line" style={{ background: color }} />
        ))}
        {base.label} base · {layerCount} layer{layerCount === 1 ? '' : 's'}
      </p>
      {panels
        .filter((panel) => panel.layers.length > 0)
        .map((panel) => (
          <div key={panel.panel}>
            <p className={chromeKickerClass()}>{panel.panel}</p>
            <ul>
              {panel.layers.map((layer, index) => (
                <li
                  key={`${panel.panel}-${index}`}
                  className={cn('truncate font-body text-xs text-flv-ink', { 'opacity-50': layer.hidden })}
                >
                  {layer.label}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  )
}
