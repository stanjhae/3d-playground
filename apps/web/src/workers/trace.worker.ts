/// <reference lib="webworker" />
import { type CaptureRequest, runCapture } from '../lib/capture/capture.ts'

/**
 * Paper capture off the main thread: find the sheet in a photo, flatten
 * it, trace the drawing and fit sketch points (`lib/capture`). One job per
 * worker; the studio ends it when done or when the person gives up.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<CaptureRequest>) => {
  const result = runCapture(event.data)
  scope.postMessage(result, result.ok ? [result.picture.data.buffer] : [])
}
