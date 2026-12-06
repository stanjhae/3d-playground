/**
 * Keeps the studio's frames from running ahead of the GPU.
 *
 * WebGL calls only queue work: the browser hands them to the GPU process
 * and returns at once. A GPU slower than the page (a software one, as on a
 * GPU-less tablet or a CI runner, or an old phone's) falls further behind
 * with every frame a drag or a pinch asks for. Nothing shows the lag until
 * something has to wait for the GPU: the next upload of a canvas (the full
 * print atlas, once the gesture lets go) or a read of the pixels. That one
 * call then waits for every queued frame to finish, and the page freezes:
 * 8 to 17 s after a pinch on CI's iPad project (Dec 2026), long enough that
 * the save the pinch made could not even start, its 2 s wait being a timer
 * on the same frozen thread.
 *
 * So each frame the studio draws leaves a fence behind it, and the next
 * frame is drawn only once the GPU has passed that fence. A frame that
 * would have to wait is put off to the next animation frame instead, so
 * the page keeps answering, and at most one frame is ever queued. A fast
 * GPU passes every fence before the next frame and nothing changes. A fence
 * that never signals (a lost context) stops holding frames after `maxWaitMs`.
 */

/** The parts of a WebGL2 context this needs; tests pass their own. */
export type FenceContext = {
  fenceSync: (condition: number, flags: number) => unknown
  getSyncParameter: (sync: never, pname: number) => unknown
  deleteSync: (sync: never) => void
  readonly SYNC_GPU_COMMANDS_COMPLETE: number
  readonly SYNC_STATUS: number
  readonly SIGNALED: number
}

/** After this long, a fence that hasn't signalled no longer holds frames back. */
export const GPU_PACING_MAX_WAIT_MS = 1_000

export function isFenceContext(context: unknown): context is FenceContext {
  return (
    typeof context === 'object' &&
    context !== null &&
    typeof (context as FenceContext).fenceSync === 'function' &&
    typeof (context as FenceContext).getSyncParameter === 'function'
  )
}

export function createGpuPacer({
  context,
  now = () => performance.now(),
  maxWaitMs = GPU_PACING_MAX_WAIT_MS,
}: {
  context: FenceContext
  now?: () => number
  maxWaitMs?: number
}) {
  let fence: { sync: unknown; at: number } | null = null

  function clear() {
    if (fence) {
      try {
        context.deleteSync(fence.sync as never)
      } catch {
        // A lost context has already let it go.
      }
    }

    fence = null
  }

  return {
    /**
     * Whether the GPU has finished the last frame drawn, so the next can be
     * drawn without queueing behind it. Never waits: a fence's status is
     * only read, and the browser updates it between tasks.
     */
    ready() {
      if (!fence) {
        return true
      }

      let status: unknown

      try {
        status = context.getSyncParameter(fence.sync as never, context.SYNC_STATUS)
      } catch {
        status = null
      }

      // Signalled, unreadable (a lost context answers null) or overdue: go on.
      if (status === context.SIGNALED || status === null || status === undefined || now() - fence.at >= maxWaitMs) {
        clear()
        return true
      }

      return false
    },
    /** Call right after a frame's draw calls are issued. */
    drew() {
      clear()

      try {
        const sync = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0)
        fence = sync ? { sync, at: now() } : null
      } catch {
        fence = null
      }
    },
    dispose: clear,
  }
}
