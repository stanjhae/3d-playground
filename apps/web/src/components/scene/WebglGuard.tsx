import { useThree } from '@react-three/fiber'
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { buttonClass } from '../ui/Button'
import { clothColorOf } from '../../lib/cloth-color'
import { colourWords } from '../../lib/colour-words'
import { useEditorStore } from '../../lib/editor-store'
import { getGarment } from '../../lib/garments'
import { isLoadError } from '../../lib/load-error'
import { requestLazyRetry } from '../../lib/retryable-lazy'
import { describeDesign, sceneName } from '../../lib/scene-description'
import { forgetFailedModel } from './forget-failed-model'
import {
  WEBGL_COPY,
  detectWebgl,
  useWebglStore,
  webglTestMode,
} from './webgl-status'

const testMode = webglTestMode({
  search: typeof window === 'undefined' ? '' : window.location.search,
  dev: import.meta.env.DEV,
})

// The `?webgl=lost` hook fires once per page load, not on every remount.
let forcedLossDone = false

type LoseContext = { loseContext: () => void; restoreContext: () => void }

declare global {
  interface Window {
    /** Dev-only: drive context loss by hand (R06 #168). */
    __flpWebgl?: {
      lose: () => void
      restore: () => void
      /** What the renderer holds on the GPU: for leak checks by hand. */
      memory: () => { geometries: number; textures: number; programs: number }
    }
  }
}

const SCENE_NAME_ID = 'studio-scene-name'
const SCENE_DESCRIPTION_ID = 'studio-scene-description'

/**
 * The canvas's name (garment, colour, the side in view) and description
 * (what is on each side). Not live regions: they would read out every
 * stroke; a screen reader reads them when it reaches the 3D view.
 */
function SceneDescription() {
  const design = useEditorStore((state) => state.document)
  const garmentId = useEditorStore((state) => state.garmentId)
  const view = useEditorStore((state) => state.cameraPreset)
  const description = useMemo(() => describeDesign({ document: design }), [design])
  const name = sceneName({
    garment: getGarment({ garmentId }).label,
    colour: colourWords({ color: clothColorOf({ document: design }) }),
    view,
  })

  return (
    <>
      <span id={SCENE_NAME_ID} className="sr-only">
        {name}
      </span>
      <p id={SCENE_DESCRIPTION_ID} className="sr-only">
        {description}
      </p>
    </>
  )
}

/**
 * Lives inside the R3F Canvas: reports context loss and restore on the
 * renderer's canvas. Listeners come off before R3F disposes the renderer,
 * so the deliberate loss on unmount is not reported.
 */
export function WebglContextWatcher() {
  const gl = useThree((state) => state.gl)
  const dispatch = useWebglStore((state) => state.dispatch)

  useEffect(() => {
    const canvas = gl.domElement

    function onLost(event: Event) {
      // Without preventDefault the browser never restores the context.
      event.preventDefault()
      dispatch('context-lost')
    }

    function onRestored() {
      dispatch('context-restored')
    }

    // A canvas is blank to a screen reader without this; the words sit beside
    // it. The plain label stays for tools that look the canvas up by it; the
    // name a screen reader reads comes from the words (`aria-labelledby`).
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', '3D preview')
    canvas.setAttribute('aria-labelledby', SCENE_NAME_ID)
    canvas.setAttribute('aria-describedby', SCENE_DESCRIPTION_ID)
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    dispatch('probe-ok')

    let ext: LoseContext | null = null

    if (import.meta.env.DEV) {
      ext = gl.getContext().getExtension('WEBGL_lose_context') as LoseContext | null
      window.__flpWebgl = {
        lose: () => ext?.loseContext(),
        restore: () => ext?.restoreContext(),
        memory: () => ({ ...gl.info.memory, programs: gl.info.programs?.length ?? 0 }),
      }

      if (testMode === 'lost' && !forcedLossDone) {
        forcedLossDone = true
        ext?.loseContext()
      }
    }

    return () => {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
    }
  }, [dispatch, gl])

  return null
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; onError: (error: unknown) => void },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    this.props.onError(error)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

function PreviewNotice({
  title,
  lead,
  onRetry,
  retryLabel = 'Try again',
}: {
  title: string
  lead: string
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <div
      role="status"
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-flv-paper px-6 text-center"
    >
      <p className="font-display text-xs tracking-[0.22em] text-flv-accent uppercase">
        {title}
      </p>
      <p className="max-w-sm font-body text-sm text-flv-muted">{lead}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className={buttonClass({ variant: 'secondary' })}
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  )
}

/**
 * Mounts the 3D canvas only when WebGL exists, and shows a short static
 * explanation while it is missing or lost. `children` must render the R3F
 * Canvas with a `WebglContextWatcher` inside it.
 */
export function WebglGuard({ children }: { children: ReactNode }) {
  const status = useWebglStore((state) => state.status)
  const generation = useWebglStore((state) => state.generation)
  const dispatch = useWebglStore((state) => state.dispatch)
  const retry = useWebglStore((state) => state.retry)
  const [available] = useState(
    () =>
      testMode !== 'none' &&
      detectWebgl({ createCanvas: () => document.createElement('canvas') }),
  )

  useEffect(() => {
    if (!available) {
      dispatch('probe-failed')
    }
  }, [available, dispatch])

  // A download that failed (the model, a 3D chunk) is not the device's
  // fault: say so, and retry on request or once the connection is back.
  // Anything else thrown in the canvas means it can't draw here.
  const failedLoad = useRef<unknown>(null)
  const onCanvasError = useCallback(
    (error: unknown) => {
      if (isLoadError(error)) {
        failedLoad.current = error
        dispatch('load-failed')
      } else {
        dispatch('canvas-failed')
      }
    },
    [dispatch],
  )
  const retryLoad = useCallback(() => {
    // R3F keeps the failed download; without this the retry throws it again.
    forgetFailedModel(failedLoad.current)
    failedLoad.current = null
    // A 3D chunk (Pattern's drape) that failed imports again.
    requestLazyRetry()
    retry()
  }, [retry])

  useEffect(() => {
    if (status !== 'load-failed') {
      return
    }

    window.addEventListener('online', retryLoad)
    return () => window.removeEventListener('online', retryLoad)
  }, [retryLoad, status])

  // The status belongs to this canvas; the next studio starts fresh.
  useEffect(
    () => () => {
      useWebglStore.setState({ status: 'checking' })
    },
    [],
  )

  if (!available || status === 'unsupported') {
    return (
      <>
        <SceneDescription />
        <PreviewNotice {...WEBGL_COPY.unsupported} />
      </>
    )
  }

  return (
    <>
      <SceneDescription />
      <CanvasErrorBoundary key={generation} onError={onCanvasError}>
        {children}
      </CanvasErrorBoundary>
      {status === 'lost' ? <PreviewNotice {...WEBGL_COPY.lost} onRetry={retry} /> : null}
      {status === 'load-failed' ? <PreviewNotice {...WEBGL_COPY.loadFailed} onRetry={retryLoad} /> : null}
      {status === 'crashed' ? <PreviewNotice {...WEBGL_COPY.crashed} onRetry={retry} /> : null}
    </>
  )
}
