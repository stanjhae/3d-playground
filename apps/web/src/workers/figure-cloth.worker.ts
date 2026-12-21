/// <reference lib="webworker" />
import { buildBodyField } from '../lib/cloth/body-field.ts'
import { type DrapeRequest, runDrapeJob } from '../lib/cloth/drape-job.ts'

/**
 * The cloth solver for a drape on a figure's own body, which is measured
 * first. Apart from `cloth.worker.ts` because measuring needs three.js and
 * its tree, nearly three times the solver: a drape on the standard form
 * doesn't download them.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<DrapeRequest>) => {
  const request = event.data
  const post = (message: Parameters<Parameters<typeof runDrapeJob>[1]>[0], transfer?: Transferable[]) => scope.postMessage(message, transfer ?? [])

  if (request?.type !== 'drape' || !request.body) {
    return
  }

  try {
    runDrapeJob(request, post, buildBodyField(request.body))
  } catch (error) {
    post({ type: 'failed', job: request.job, message: error instanceof Error ? error.message : 'The body couldn’t be measured' })
  }
}
