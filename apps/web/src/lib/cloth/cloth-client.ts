import type { CanonicalPattern } from '../pattern/pattern-document.ts'
import { hashPattern } from '../pattern/pattern-hash.ts'
import type { BodyMesh } from './body-field.ts'
import type { ColliderBuild } from './colliders.ts'
import { deviceCollisionMode } from './collision-mode.ts'
import type { DrapeMessage, DrapeRequest, DrapedMesh, OcclusionRequest } from './drape-job.ts'
import { bakeOcclusion } from './occlusion.ts'
import { DRAPE_ENGINE_VERSION, SOLVER_VERSION } from './solver.ts'

/**
 * Drapes patterns in the cloth worker for the studio. Only the newest
 * request runs: asking again ends the worker mid-drape and starts afresh,
 * and the older promise rejects with `DrapeCancelled`. Finished drapes are
 * kept in memory by pattern hash, body and solver version, so undo and redo
 * come back at once.
 */
export class DrapeCancelled extends Error {
  constructor() {
    super('The drape was replaced by a newer one')
    this.name = 'DrapeCancelled'
  }
}

type WorkerLike = {
  postMessage: (message: DrapeRequest | OcclusionRequest) => void
  terminate: () => void
  onmessage: ((event: MessageEvent<DrapeMessage>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

const CACHE_LIMIT = 12

/** A drape on a figure's own body has a worker with the code that measures it. */
function spawnWorker({ figure }: { figure: boolean }) {
  const worker = figure
    ? new Worker(new URL('../../workers/figure-cloth.worker.ts', import.meta.url), { type: 'module' })
    : new Worker(new URL('../../workers/cloth.worker.ts', import.meta.url), { type: 'module' })
  return worker as unknown as WorkerLike
}

export function createDrapeClient({
  spawn = spawnWorker,
  collision = deviceCollisionMode(),
}: { spawn?: (wanted: { figure: boolean }) => WorkerLike; collision?: DrapeRequest['collision'] } = {}) {
  const cache = new Map<string, DrapedMesh>()
  let worker: WorkerLike | null = null
  let job = 0
  let pending: { job: number; reject: (error: Error) => void } | null = null
  /** The drape running now: asking for the same pattern again joins it rather than cancelling it. */
  let inflight: { key: string; promise: Promise<DrapedMesh>; listeners: Set<(fraction: number) => void> } | null = null
  /** How many drapes actually ran (the e2e checks a reload runs none). */
  let runs = 0

  function stop() {
    worker?.terminate()
    worker = null
    pending?.reject(new DrapeCancelled())
    pending = null
    inflight = null
  }

  async function keyFor(pattern: CanonicalPattern, build: ColliderBuild, body?: BodyMesh | null) {
    // A light-mode drape is a little different from a full one: keep them apart.
    return `${await hashPattern({ pattern })}|${body?.key ?? build}|${SOLVER_VERSION}|e${DRAPE_ENGINE_VERSION}${collision === 'light' ? '|light' : ''}`
  }

  return {
    get runs() {
      return runs
    },

    /** A finished drape for this pattern, if one is cached. */
    async cached({ pattern, build = 'neutral', body }: { pattern: CanonicalPattern; build?: ColliderBuild; body?: BodyMesh | null }) {
      return cache.get(await keyFor(pattern, build, body)) ?? null
    },

    /** Keep a drape that came from elsewhere (the server's stored mesh). */
    async remember({ pattern, build = 'neutral', body, mesh }: { pattern: CanonicalPattern; build?: ColliderBuild; body?: BodyMesh | null; mesh: DrapedMesh }) {
      cache.set(await keyFor(pattern, build, body), mesh)
    },

    async drape({
      pattern,
      build = 'neutral',
      body,
      onProgress,
    }: {
      pattern: CanonicalPattern
      build?: ColliderBuild
      /** The figure to drape on; the standard drape body when absent. */
      body?: BodyMesh | null
      onProgress?: (fraction: number) => void
    }): Promise<DrapedMesh> {
      const key = await keyFor(pattern, build, body)
      const hit = cache.get(key)

      // Already draped (perhaps while this caller was hashing): say it's done.
      if (hit) {
        onProgress?.(1)
        return hit
      }

      // Two views of one garment (or a publish) asking for the same drape share it.
      if (inflight?.key === key) {
        if (onProgress) {
          inflight.listeners.add(onProgress)
        }

        return inflight.promise
      }

      job += 1
      const mine = job
      // A drape of anything else is now stale.
      stop()
      runs += 1
      const current = spawn({ figure: Boolean(body) })
      worker = current
      const listeners = new Set<(fraction: number) => void>(onProgress ? [onProgress] : [])
      const report = (fraction: number) => listeners.forEach((listener) => listener(fraction))

      const promise = new Promise<DrapedMesh>((resolve, reject) => {
        pending = { job: mine, reject }

        current.onmessage = (event) => {
          const message = event.data

          if (message.job !== mine) {
            return
          }

          if (message.type === 'progress') {
            report(message.fraction)
            return
          }

          pending = null
          current.terminate()

          if (worker === current) {
            worker = null
          }

          if (message.type === 'failed') {
            reject(new Error(message.message))
            return
          }

          if (message.type !== 'done') {
            return
          }

          cache.set(key, message.mesh)

          while (cache.size > CACHE_LIMIT) {
            cache.delete(cache.keys().next().value!)
          }

          report(1)
          resolve(message.mesh)
        }

        current.onerror = (event) => {
          pending = null
          current.terminate()
          reject(new Error(event.message || 'The cloth worker stopped'))
        }

        current.postMessage({ type: 'drape', job: mine, pattern, build, ...(body ? { body } : {}), collision })
      })

      inflight = { key, promise, listeners }
      // Settled either way, it's no longer the one running.
      void promise.then(
        () => {
          if (inflight?.promise === promise) inflight = null
        },
        () => {
          if (inflight?.promise === promise) inflight = null
        },
      )
      return promise
    },

    /**
     * The mesh with its ambient occlusion baked (`occlusion.ts`): a fresh
     * drape has it already; a stored one is baked in a worker of its own,
     * so a drape running meanwhile carries on. Off the main thread where
     * workers run; on it where they don't.
     */
    async withOcclusion({ mesh }: { mesh: DrapedMesh }): Promise<DrapedMesh> {
      if (mesh.occlusion) {
        return mesh
      }

      const occlusion = await new Promise<Uint8Array>((resolve) => {
        let baker: WorkerLike | null = null
        const inline = () => {
          baker?.terminate()
          resolve(bakeOcclusion(mesh))
        }

        try {
          baker = spawn({ figure: false })
        } catch {
          inline()
          return
        }

        const worker = baker
        worker.onmessage = (event) => {
          worker.terminate()

          if (event.data.type === 'occluded') {
            resolve(event.data.occlusion)
          } else {
            inline()
          }
        }
        worker.onerror = inline
        worker.postMessage({
          type: 'occlusion',
          job: 0,
          positions: mesh.positions.slice(),
          normals: mesh.normals.slice(),
          indices: mesh.indices.slice(),
        })
      })

      // The cache keeps the baked mesh, so undo and redo don't bake again.
      mesh.occlusion = occlusion
      return mesh
    },

    /** Ends any drape, including one still being prepared. */
    cancel() {
      job += 1
      stop()
    },
  }
}

export type DrapeClient = ReturnType<typeof createDrapeClient>
