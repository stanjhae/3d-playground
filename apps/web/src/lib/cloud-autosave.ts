import { atlasBuildState, useAtlasBuild } from './atlas-status.ts'
import { accountGuard } from './auth/session-store.ts'
import {
  RECOVERY_WRITER_ID,
  type RecoveryStorage,
  type RecoveryWriteResult,
  type StorageFailure,
  clearRecovery,
  writePendingRecovery,
  writeRecovery,
} from './cloud-recovery.ts'
import { resolveGarmentId } from './design-schema.ts'
import { getCanonicalDocument, useEditorStore } from './editor-store.ts'
import { saveDesignVersion } from './flp-api/client.ts'
import {
  type SaveController,
  type SaveControllerOptions,
  type SaveState,
  createSaveController,
} from './save-controller.ts'
import { track, trackAssumptionOnce, trackTiming } from './assumption-events.ts'
import { isTryOn } from './try-on.ts'

/**
 * Binds the editor store to a save controller for one open cloud design
 * (S04 #173): every committed revision is offered for saving, and each
 * acknowledgement moves the store's cloud head. Returns a stop function
 * that cancels without marking anything saved.
 */
export function startCloudAutosave({
  designId,
  onState,
  save = ({ designId: id, baseSeq, mutationKey, document, kind = 'autosave', label }) =>
    saveDesignVersion({
      designId: id,
      request: { baseSeq, mutationKey, kind, ...(label ? { label } : {}), content: document },
    }),
  thumbnails,
  ...timing
}: {
  designId: string
  onState?: (state: SaveState, controller: SaveController) => void
  save?: SaveControllerOptions['save']
  /**
   * The My Studio card's 3D still (`startDraftThumbnails`). On by default in
   * a browser; `null` turns it off.
   */
  thumbnails?: DraftThumbnailHooks | null
} & Pick<SaveControllerOptions, 'debounceMs' | 'setTimer' | 'clearTimer' | 'newKey'>) {
  const editor = useEditorStore.getState()
  const controller = createSaveController({
    designId,
    headSeq: editor.cloud?.headSeq ?? 1,
    // A design made from a draft holds the revision it was made at; edits since are saved at once (below).
    revision: editor.cloud?.savedRevision ?? editor.revision,
    // Request to acknowledgement (Q08 #193): acknowledged saves only.
    save: async (request) => {
      const sentAt = performance.now()
      const result = await save(request)

      if (result.ok) {
        trackTiming({ name: 'save_ack', ms: performance.now() - sentAt })
      } else {
        void track({ name: 'save_failed' })
      }

      return result
    },
    onAcknowledged: ({ headSeq, savedAt }) => {
      // A save that lands after the studio closed (`stop({ saveFirst })`)
      // must not move another open design's head.
      if (useEditorStore.getState().cloud?.designId !== designId) {
        trackAssumptionOnce({ name: 'design_saved', scope: designId })
        return
      }

      useEditorStore.getState().setCloudHead({ headSeq })
      if (savedAt) {
        useEditorStore.getState().setCloudSavedAt({ savedAt })
      }
      trackAssumptionOnce({ name: 'design_saved', scope: designId })
    },
    ...timing,
  })

  onState?.(controller.getState(), controller)

  if (editor.cloud?.savedRevision !== undefined && editor.revision > editor.cloud.savedRevision) {
    controller.notify({ revision: editor.revision, document: getCanonicalDocument() })
  }

  const stopState = controller.subscribe((state) => onState?.(state, controller))
  const stopEditor = useEditorStore.subscribe((state, previous) => {
    // A reload (e.g. after a restore) is not an edit; the hook starts a
    // fresh controller for it.
    if (
      state.revision !== previous.revision &&
      state.cloudLoad === previous.cloudLoad &&
      state.cloud?.designId === designId
    ) {
      controller.notify({ revision: state.revision, document: getCanonicalDocument() })
    }
  })

  const hooks = thumbnails === undefined ? browserThumbnailHooks({ designId }) : thumbnails
  const stills = hooks ? startDraftThumbnails({ designId, controller, hooks }) : null

  return {
    controller,
    /**
     * `saveFirst`: the studio is closing on this design (not a reload,
     * another design or another account), so pending edits are sent before
     * the controller stops. Resolves when it has stopped.
     */
    stop({ saveFirst = false }: { saveFirst?: boolean } = {}) {
      // Before the save is cancelled: a still due for the saved head is taken as the studio closes.
      stills?.stop()
      stopState()
      stopEditor()

      if (saveFirst) {
        return controller.finish()
      }

      controller.cancel()
      return Promise.resolve()
    },
  }
}

/** What the card stills need from the page; tests pass their own. */
export type DraftThumbnailHooks = {
  /** The stored still's version, null for none, or undefined when it can't be read. */
  readStored: () => Promise<number | null | undefined>
  /**
   * A front still as a data URL, or '' when none could be taken. `ready` is
   * asked again just before the frame is drawn: false (an edit, a save, the
   * person busy again) skips it.
   */
  capture: ({ ready }: { ready: () => boolean }) => Promise<string>
  upload: ({ seq, data }: { seq: number; data: string }) => Promise<boolean>
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  /** The person is mid-gesture or has just touched the page, or the studio is busy: wait. */
  busy?: () => boolean
  /**
   * Starts watching the page; `onHidden` is called when it is hidden
   * (another tab, the app in the background). Returns a stop function.
   */
  listen?: ({ onHidden }: { onHidden: () => void }) => () => void
}

/** How long the saved design stays untouched before its card still is taken. */
export const THUMBNAIL_IDLE_MS = 500

/**
 * After a still that couldn't be taken (the 3D view hidden behind the flat
 * sides, say): the next try waits this long, not the idle wait, so a studio
 * left on the flat sides isn't asked every half second.
 */
export const THUMBNAIL_RETRY_MS = 5_000

/** No still within this long of the person's last touch, click, key or wheel. */
export const THUMBNAIL_QUIET_MS = 1_500

/**
 * Keeps the My Studio card of one open cloud design a 3D picture
 * (collaborator point 13). Once autosave goes quiet with every edit saved
 * and the stored still shows an older version (or none: older designs
 * upgrade the first time they are opened), a front still is taken
 * (`captureFrontThumbnail`, drawn with its own camera, so the studio never changes) and stored as that
 * version's. Also taken when the page is hidden and as the studio closes,
 * if one is still due. One still per saved version; a failed one is tried
 * again after the next save.
 */
export function startDraftThumbnails({
  designId,
  controller,
  hooks,
  idleMs = THUMBNAIL_IDLE_MS,
  retryMs = THUMBNAIL_RETRY_MS,
}: {
  designId: string
  controller: SaveController
  hooks: DraftThumbnailHooks
  idleMs?: number
  retryMs?: number
}) {
  const setTimer = hooks.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms))
  const clearTimer = hooks.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  // undefined until the stored still has been read: nothing is taken blind.
  let storedSeq: number | null | undefined
  // Versions already tried this session, so a failure doesn't loop.
  const tried = new Set<number>()
  let timer: unknown = null
  let running: Promise<void> | null = null
  let stopped = false

  function due() {
    const state = controller.getState()
    const editor = useEditorStore.getState()
    return (
      storedSeq !== undefined &&
      state.status === 'saved' &&
      state.headSeq !== storedSeq &&
      !tried.has(state.headSeq) &&
      editor.cloud?.designId === designId &&
      editor.revision <= state.savedRevision
    )
  }

  function schedule({ ms = idleMs }: { ms?: number } = {}) {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }

    if (!stopped && due()) {
      timer = setTimer(() => {
        timer = null
        void take()
      }, ms)
    }
  }

  function take(): Promise<void> {
    if (running || !due()) {
      return running ?? Promise.resolve()
    }

    if (!stopped && hooks.busy?.()) {
      schedule()
      return Promise.resolve()
    }

    const seq = controller.getState().headSeq
    const revision = useEditorStore.getState().revision
    // Still this saved version, untouched, and nobody busy: else not now.
    const ready = () =>
      useEditorStore.getState().revision === revision &&
      controller.getState().headSeq === seq &&
      (stopped || !hooks.busy?.())
    let missed = false
    tried.add(seq)
    running = (async () => {
      const still = await hooks.capture({ ready })

      // An edit made while it was taken isn't in the saved version.
      if (!still || useEditorStore.getState().revision !== revision) {
        tried.delete(seq)
        missed = true
        return
      }

      const data = still.slice(still.indexOf(',') + 1)

      if (await hooks.upload({ seq, data })) {
        storedSeq = Math.max(storedSeq ?? 0, seq)
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        running = null
        // An edit is rescheduled by its own save; a still that couldn't be
        // taken waits longer before the next try.
        schedule(missed ? { ms: retryMs } : {})
      })
    return running
  }

  void hooks
    .readStored()
    .catch(() => undefined)
    .then((seq) => {
      storedSeq = seq
      schedule()
    })

  const stopController = controller.subscribe(() => schedule())
  const stopEditor = useEditorStore.subscribe((state, previous) => {
    if (state.revision !== previous.revision) {
      schedule()
    }
  })
  const stopListening = hooks.listen?.({
    onHidden: () => {
      void take()
    },
  })

  return {
    /** Takes a due still now (tests); resolves when it is stored or skipped. */
    takeNow: take,
    stop() {
      // Leaving the studio: a due still is taken now, while the stage is still up.
      if (!stopped && timer !== null) {
        void take()
      }

      stopped = true

      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }

      stopController()
      stopEditor()
      stopListening?.()
    },
  }
}

/** The page's own hooks: the studio canvas and the API. Null outside a browser. */
function browserThumbnailHooks({ designId }: { designId: string }): DraftThumbnailHooks | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }

  let pointers = 0
  // The last touch, click, key or wheel: a still drawn just as the person
  // goes on would hold up what they do next (and the save it makes).
  let lastInput = Number.NEGATIVE_INFINITY
  const touched = () => {
    lastInput = performance.now()
  }
  const down = () => {
    pointers += 1
    touched()
  }
  const up = () => {
    pointers = 0
    touched()
  }

  // Not while the person is mid-gesture or has just touched the page, a
  // publish is taking its own stills, or the 3D view isn't the whole design yet.
  const busy = () => {
    const editor = useEditorStore.getState()
    const build = useAtlasBuild.getState().build
    return (
      pointers > 0 ||
      performance.now() - lastInput < THUMBNAIL_QUIET_MS ||
      editor.capturingAngles ||
      editor.activeStroke !== null ||
      editor.activeLayerEdit !== null ||
      (build !== null && atlasBuildState({ build, document: editor.document, revision: editor.revision }) === 'loading')
    )
  }

  return {
    readStored: async () => {
      const { getDraftThumbnail } = await import('./flp-api/thumbnail-client.ts')
      const result = await getDraftThumbnail({ designId })
      return result.ok ? result.data.seq : undefined
    },
    capture: async ({ ready }) => {
      const [{ captureFrontThumbnail, thumbnailFrontView }, { getStudioCanvas }] = await Promise.all([
        import('./draft-thumbnail-capture.ts'),
        import('../components/editor/PublishBar.tsx'),
      ])
      return captureFrontThumbnail({
        canvas: getStudioCanvas(),
        ready: () => ready() && !busy(),
        frontView: ({ scene }) => {
          const editor = useEditorStore.getState()
          const tryOn = isTryOn(editor)
          // As the studio frames it (`AtelierScene`).
          const framing =
            !tryOn && resolveGarmentId({ garmentId: editor.garmentId }) === 'tee' && !editor.document.modelSrc ? 'garment' : 'figure'
          return thumbnailFrontView({ scene, modelFrame: tryOn ? undefined : editor.document.modelFrame, framing })
        },
      })
    },
    upload: async ({ seq, data }) => {
      const { uploadDraftThumbnail } = await import('./flp-api/thumbnail-client.ts')
      const result = await uploadDraftThumbnail({ designId, seq, data })
      return result.ok
    },
    busy,
    // After the wait, only once the browser is idle (no input or frame due),
    // and at most a couple of seconds later than that.
    setTimer: (callback, ms) => {
      const handle: { timeout?: ReturnType<typeof setTimeout>; idle?: number } = {}
      handle.timeout = setTimeout(() => {
        handle.timeout = undefined

        if (typeof window.requestIdleCallback === 'function') {
          handle.idle = window.requestIdleCallback(callback, { timeout: 2_000 })
        } else {
          callback()
        }
      }, ms)
      return handle
    },
    clearTimer: (handle) => {
      const { timeout, idle } = handle as { timeout?: ReturnType<typeof setTimeout>; idle?: number }

      if (timeout !== undefined) {
        clearTimeout(timeout)
      }

      if (idle !== undefined) {
        window.cancelIdleCallback(idle)
      }
    },
    listen: ({ onHidden }) => {
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
          onHidden()
        }
      }

      window.addEventListener('pointerdown', down, true)
      window.addEventListener('pointerup', up, true)
      window.addEventListener('pointercancel', up, true)
      window.addEventListener('keydown', touched, true)
      window.addEventListener('wheel', touched, { capture: true, passive: true })
      document.addEventListener('visibilitychange', onVisibility)
      return () => {
        window.removeEventListener('pointerdown', down, true)
        window.removeEventListener('pointerup', up, true)
        window.removeEventListener('pointercancel', up, true)
        window.removeEventListener('keydown', touched, true)
        window.removeEventListener('wheel', touched, { capture: true })
        document.removeEventListener('visibilitychange', onVisibility)
      }
    },
  }
}

export type LocalCopyState =
  | { status: 'none' }
  | { status: 'kept' }
  | { status: 'failed'; reason: StorageFailure }

/**
 * Keeps unacknowledged revisions of one cloud design in owner-scoped local
 * recovery (S05 #174): written on every revision the cloud has not
 * acknowledged, re-based or cleared on each acknowledgement. Every write
 * and clear is under this tab's writer id, so another tab on the same
 * design never loses its own unsaved copy to this one. Writes are
 * serialized and stop once the account or design changes. A failed write
 * is reported, never treated as saved.
 */
export function startCloudRecovery({
  designId,
  ownerId,
  storage,
  controller,
  onLocal,
  writerId = RECOVERY_WRITER_ID,
}: {
  designId: string
  ownerId: string
  writerId?: string
  storage: RecoveryStorage
  controller: SaveController
  onLocal?: (state: LocalCopyState) => void
}) {
  let stopped = false
  let queue: Promise<unknown> = Promise.resolve()
  const sameAccount = accountGuard()

  function live() {
    return !stopped && sameAccount() && useEditorStore.getState().cloud?.designId === designId
  }

  function enqueue(run: () => Promise<RecoveryWriteResult>, kept: boolean) {
    queue = queue.then(async () => {
      if (!live()) {
        return
      }

      const result = await run()

      if (stopped) {
        return
      }

      onLocal?.(
        result.ok
          ? { status: kept ? 'kept' : 'none' }
          : { status: 'failed', reason: result.reason },
      )
    })
    return queue
  }

  function keep() {
    const editor = useEditorStore.getState()

    if (!editor.cloud) {
      return queue
    }

    const revision = editor.revision
    // The controller's head is the base the next save will send; the store
    // hears about an acknowledgement only after the controller does.
    const baseSeq = controller.getState().headSeq
    const document = getCanonicalDocument()

    return enqueue(
      () => writeRecovery({ storage, ownerId, designId, writerId, baseSeq, revision, document }),
      true,
    )
  }

  const stopEditor = useEditorStore.subscribe((state, previous) => {
    if (
      state.revision !== previous.revision &&
      state.cloud?.designId === designId &&
      state.revision > controller.getState().savedRevision
    ) {
      void keep()
    }
  })

  let acknowledged = controller.getState().savedRevision
  const stopController = controller.subscribe((state) => {
    if (state.savedRevision === acknowledged) {
      return
    }

    acknowledged = state.savedRevision

    // Newer edits are still only local: keep them on the new cloud base.
    if (useEditorStore.getState().revision > acknowledged) {
      void keep()
    } else {
      void enqueue(() => clearRecovery({ storage, ownerId, designId, writerId }), false)
    }
  })

  // A write already under way may not finish if the page is going away.
  const keepAsPageGoes = () => {
    const editor = useEditorStore.getState()

    if (live() && editor.revision > controller.getState().savedRevision) {
      writePendingRecovery({
        store: window.localStorage,
        ownerId,
        designId,
        writerId,
        baseSeq: controller.getState().headSeq,
        revision: editor.revision,
        document: getCanonicalDocument(),
      })
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', keepAsPageGoes)
  }

  // Work made before this started (a recovered copy) is kept at once.
  if (useEditorStore.getState().revision > acknowledged) {
    void keep()
  }

  return {
    /** Resolves once queued writes have settled (tests). */
    settled: () => queue,
    stop() {
      stopped = true
      stopEditor()
      stopController()

      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', keepAsPageGoes)
      }
    },
  }
}
