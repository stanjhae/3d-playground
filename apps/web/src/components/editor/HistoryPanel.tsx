import { type RefObject, useEffect, useRef, useState } from 'react'

import { accountGuard } from '../../lib/auth/session-store'
import { readCanonicalDocument, type CanonicalDocument } from '../../lib/canonical-document'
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
  VERSION_CHANGE_GROUP_LABELS,
  type HistoryList,
  type VersionChangeGroup,
  type VersionComparison,
  type VersionPreview,
  checkCheckpointName,
  checkVersionName,
  compareVersions,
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

/** One side of a comparison: a saved version, or the draft open in the studio. */
type CompareSide = number | 'draft'

type CompareState =
  | { key: string; status: 'loading' }
  | { key: string; status: 'ready'; older: CompareSide; newer: CompareSide; result: VersionComparison }

/** Older first: lower versions first, the draft last (it is newer than any save). */
function orderSides(sides: CompareSide[]) {
  return [...sides].sort((a, b) => (a === 'draft' ? 1 : b === 'draft' ? -1 : a - b))
}

function sideName(side: CompareSide) {
  return side === 'draft' ? 'Current draft' : `v${side}`
}

/**
 * A side's document, read-only: a saved version fetched as `showPreview`
 * does, or a copy of the draft, so comparing never reaches the editor store.
 */
async function readSide({ designId, side }: { designId: string; side: CompareSide }): Promise<CanonicalDocument | null> {
  if (side === 'draft') {
    return structuredClone(getCanonicalDocument())
  }

  const result = await getDesignVersion({ designId, seq: side })
  const checked = result.ok ? readCanonicalDocument({ value: result.data.content }) : null
  return checked?.ok ? checked.document : null
}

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
  // Side-by-side comparison (FLV2-05): up to two picks, then a read-only block.
  const [picks, setPicks] = useState<CompareSide[]>([])
  const [comparison, setComparison] = useState<CompareState | null>(null)
  const restoreKey = useRef<string | null>(null)
  const panel = useRef<HTMLElement | null>(null)
  const compareBlock = useRef<HTMLElement | null>(null)
  const designId = cloud?.designId ?? null
  const compareKey = picks.length === 2 ? orderSides(picks).join(':') : null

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
    setPicks([])

    if (open && designId) {
      void loadPage({ append: false })
    }
    // Reload the first page when the panel opens or the design changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only those two
  }, [open, designId])

  useEffect(() => {
    if (!compareKey || !designId) {
      setComparison(null)
      return
    }

    let cancelled = false
    const [older, newer] = orderSides(picks) as [CompareSide, CompareSide]
    setComparison({ key: compareKey, status: 'loading' })

    void Promise.all([readSide({ designId, side: older }), readSide({ designId, side: newer })]).then(([from, to]) => {
      if (cancelled) {
        return
      }

      if (!from || !to) {
        setComparison(null)
        setError(`${sideName(older)} and ${sideName(newer)} could not be compared.`)
        return
      }

      setComparison({ key: compareKey, status: 'ready', older, newer, result: compareVersions({ older: from, newer: to }) })
      // The dock is short: bring the comparison up into it.
      requestAnimationFrame(() => compareBlock.current?.scrollIntoView({ block: 'nearest' }))
    })

    return () => {
      cancelled = true
    }
    // `picks` is read through `compareKey`, which names the same two sides.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the pair and design
  }, [compareKey, designId])

  if (!cloud) {
    return null
  }

  const headSeq = cloud.headSeq
  const unsaved = saveStatus !== null && saveStatus !== 'saved'
  const newer = list.versions.length > 0 && (list.versions[0]?.seq ?? 0) < headSeq

  /** Picks or drops a side; a third pick drops the earliest, so two stay. */
  function togglePick(side: CompareSide) {
    setError(null)
    setPicks((current) => (current.includes(side) ? current.filter((each) => each !== side) : [...current, side].slice(-2)))
  }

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
    // A reload that lands after a switch of design or account is dropped.
    const stillSameAccount = accountGuard()
    const isCurrent = () => stillSameAccount() && useEditorStore.getState().cloud?.designId === designId
    const outcome = await restoreFromHistory({
      fromSeq: restoring.seq,
      saveFirst: restoring.saveFirst,
      controller,
      mutationKey: restoreKey.current,
      restore: (request) => restoreDesignVersion({ designId, request }),
      // One undo step, so Undo brings back what was there before.
      reload: async () => (await loadCloudDesign({ designId, undoable: true, isCurrent })).ok,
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
        ? `Restored v${outcome.version.restoredFromSeq} as v${outcome.version.seq}. Undo brings back what you had. Your published design is unchanged.`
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
          {picks.length === 1 ? (
            <div className="flex flex-col gap-1 border border-flv-line p-2">
              <p className="font-body text-xs text-flv-ink">
                {picks[0] === 'draft'
                  ? 'Pick a version to compare with the current draft.'
                  : `Comparing ${sideName(picks[0]!)}: pick another version, or the current draft.`}
              </p>
              <div className="flex flex-wrap gap-x-3">
                {picks[0] === 'draft' ? null : (
                  <button
                    type="button"
                    onClick={() => togglePick('draft')}
                    className={cn(action, chromeTextClass())}
                  >
                    Current draft
                  </button>
                )}
                <button type="button" onClick={() => setPicks([])} className={cn(action, chromeTextClass())}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {comparison && designId ? (
            <CompareBlock
              ref={compareBlock}
              designId={designId}
              headSeq={headSeq}
              unsaved={unsaved}
              comparison={comparison}
              sides={orderSides(picks)}
              onClose={() => setPicks([])}
            />
          ) : null}
          <ol className="flex flex-col gap-1">
            {list.versions.map((version) => {
              const row = versionRow({ version, headSeq, publishedSeq: list.publishedSeq })
              const previewing = preview?.seq === row.seq
              const picked = picks.includes(row.seq)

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
                    <button
                      type="button"
                      aria-pressed={picked}
                      aria-label={`Compare v${row.seq}`}
                      onClick={() => togglePick(row.seq)}
                      className={cn(action, chromeTextClass(), { 'text-flv-accent': picked })}
                    >
                      {picked ? 'Comparing' : 'Compare'}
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
                        published design does not change until you republish.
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
 * document when `frame` comes near the screen. The drawing code loads on
 * first use, so the studio doesn't carry it until history is open.
 */
function useVersionStill({ designId, seq, frame }: { designId: string; seq: number; frame: RefObject<HTMLElement | null> }) {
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
  }, [designId, seq, frame])

  return src
}

function VersionThumb({ designId, seq }: { designId: string; seq: number }) {
  const frame = useRef<HTMLDivElement>(null)
  const src = useVersionStill({ designId, seq, frame })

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

/**
 * One side's still, larger than a row's. The draft has no stored picture of
 * its own, so it shows the last save's (the head) and says so when there
 * are unsaved edits; its listed changes still read the live draft.
 */
function CompareStill({
  designId,
  side,
  headSeq,
  unsaved,
}: {
  designId: string
  side: CompareSide
  headSeq: number
  unsaved: boolean
}) {
  const frame = useRef<HTMLElement>(null)
  const seq = side === 'draft' ? headSeq : side
  const src = useVersionStill({ designId, seq, frame })

  return (
    <figure ref={frame} className="flex min-w-0 flex-col gap-1" data-compare-side={side}>
      <div
        data-version-thumbnail={src ? 'still' : 'placeholder'}
        className="flex h-40 w-full items-center justify-center overflow-hidden rounded-md bg-flv-soft"
      >
        {src ? (
          <img
            src={src}
            alt={`${sideName(side)}, front`}
            decoding="async"
            className="h-[92%] w-auto max-w-full object-contain"
          />
        ) : null}
      </div>
      <figcaption className="flex flex-col">
        <span className={cn('truncate', chromeTextClass())}>{sideName(side)}</span>
        {side === 'draft' && unsaved ? (
          <span className={chromeMutedClass()}>Picture from v{headSeq}, the last save</span>
        ) : null}
      </figcaption>
    </figure>
  )
}

const GROUP_ORDER: readonly VersionChangeGroup[] = ['base', 'layers', 'shape', 'structure']

/**
 * Two versions side by side, with what changed between them listed below.
 * Read-only: nothing here writes to the editor store or the draft.
 */
function CompareBlock({
  ref,
  designId,
  headSeq,
  unsaved,
  comparison,
  sides,
  onClose,
}: {
  ref: RefObject<HTMLElement | null>
  designId: string
  headSeq: number
  unsaved: boolean
  comparison: CompareState
  sides: CompareSide[]
  onClose: () => void
}) {
  const [older, newer] = comparison.status === 'ready' ? [comparison.older, comparison.newer] : sides
  const title = older !== undefined && newer !== undefined ? `${sideName(older)} → ${sideName(newer)}` : 'Comparison'

  return (
    <section
      ref={ref}
      aria-label={`Compare ${title}`}
      data-testid="version-compare"
      className="flex flex-col gap-2 bg-flv-paper/60 p-2"
    >
      <div className="flex items-center justify-between gap-2">
        <p className={chromeMutedClass()}>Read-only comparison · your draft stays as it is</p>
        <button type="button" onClick={onClose} className={cn(action, chromeTextClass())}>
          Close
        </button>
      </div>
      {older !== undefined && newer !== undefined ? (
        <div className="grid grid-cols-2 gap-2">
          <CompareStill designId={designId} side={older} headSeq={headSeq} unsaved={unsaved} />
          <CompareStill designId={designId} side={newer} headSeq={headSeq} unsaved={unsaved} />
        </div>
      ) : null}
      {comparison.status === 'loading' ? (
        <p className={chromeMutedClass()}>Comparing…</p>
      ) : comparison.result.same ? (
        <p className="font-body text-xs text-flv-ink">No differences between {title}.</p>
      ) : (
        <div className="flex flex-col gap-2" aria-label={`Changes from ${title}`}>
          {GROUP_ORDER.map((group) => {
            const changes = comparison.result.changes.filter((change) => change.group === group)

            return changes.length > 0 ? (
              <div key={group}>
                <p className={chromeKickerClass()}>{VERSION_CHANGE_GROUP_LABELS[group]}</p>
                <ul className="flex flex-col gap-0.5">
                  {changes.map((change, index) => (
                    <li key={`${group}-${index}`} className="flex flex-col gap-0.5 font-body text-xs break-words text-flv-ink">
                      {change.label}
                      {change.colors ? (
                        <span aria-hidden className="flex items-center gap-1">
                          {change.colors.from.map((color, at) => (
                            <span key={`from-${at}`} className="size-4 border border-flv-line" style={{ background: color }} />
                          ))}
                          <span className="text-flv-muted">→</span>
                          {change.colors.to.map((color, at) => (
                            <span key={`to-${at}`} className="size-4 border border-flv-line" style={{ background: color }} />
                          ))}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null
          })}
        </div>
      )}
    </section>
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
