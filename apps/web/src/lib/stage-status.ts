import { create } from 'zustand'

/**
 * Whether the studio's 3D stage is still waiting for its garment: from the
 * stage mounting until the garment has rendered, and again while a new
 * garment's model loads. The stage shows its loader meanwhile (beta audit
 * P1-3: 8 s of blank stage on a slow phone), and analytics waits for it so
 * PostHog's download doesn't compete with the garment's.
 */
type StageStatus = {
  /** A studio stage is on the page. */
  mounted: boolean
  /** Its garment has rendered (the Suspense around it resolved). */
  garmentShown: boolean
}

export const useStageStatus = create<StageStatus>(() => ({ mounted: false, garmentShown: false }))

export function stageLoading(state: StageStatus) {
  return state.mounted && !state.garmentShown
}

export function markStageMounted({ mounted }: { mounted: boolean }) {
  useStageStatus.setState({ mounted, garmentShown: false })
}

export function markGarmentShown({ shown }: { shown: boolean }) {
  useStageStatus.setState({ garmentShown: shown })
}

/**
 * Resolves once no stage is waiting for its garment (at once on a page
 * without one), or after `timeoutMs` whatever happens, so a model that never
 * arrives doesn't hold up what waits on it.
 */
export function whenStageSettles({
  timeoutMs,
  store = useStageStatus,
}: {
  timeoutMs: number
  store?: Pick<typeof useStageStatus, 'getState' | 'subscribe'>
}) {
  return new Promise<void>((resolve) => {
    if (!stageLoading(store.getState())) {
      resolve()
      return
    }

    const done = () => {
      clearTimeout(timer)
      unsubscribe()
      resolve()
    }
    const timer = setTimeout(done, timeoutMs)
    const unsubscribe = store.subscribe((state) => {
      if (!stageLoading(state)) {
        done()
      }
    })
  })
}
