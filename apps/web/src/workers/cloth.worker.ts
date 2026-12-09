/// <reference lib="webworker" />
import { type DrapeRequest, type OcclusionRequest, runDrapeJob, runOcclusionJob } from '../lib/cloth/drape-job.ts'

/**
 * The cloth solver off the main thread. One job at a time: the studio
 * cancels a stale drape by ending this worker and starting a new one.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<DrapeRequest | OcclusionRequest>) => {
  const post = (message: Parameters<Parameters<typeof runDrapeJob>[1]>[0], transfer?: Transferable[]) => scope.postMessage(message, transfer ?? [])

  if (event.data?.type === 'drape') {
    runDrapeJob(event.data, post)
  } else if (event.data?.type === 'occlusion') {
    runOcclusionJob(event.data, post)
  }
}
