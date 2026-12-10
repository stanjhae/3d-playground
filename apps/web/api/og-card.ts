import { withErrorReporting } from '../src/lib/error-tunnel.ts'
import { handleShareCardImage } from '../src/lib/flp-api/share-card-image.ts'

/** `/s/:slug/card.jpg`: a listed design's link-preview card, drawn from its front view (vercel.json). */
const handle = withErrorReporting((request) => handleShareCardImage({ request }))

export function GET(request: Request) {
  return handle(request)
}

export default {
  fetch(request: Request) {
    return handle(request)
  },
}
