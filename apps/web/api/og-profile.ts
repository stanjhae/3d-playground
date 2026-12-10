import { withErrorReporting } from '../src/lib/error-tunnel.ts'
import { handleProfilePage } from '../src/lib/flp-api/profile-page.ts'

/** `/u/:handle`: the app shell with the designer's own link preview, or a 404 (vercel.json). */
const handle = withErrorReporting((request) => handleProfilePage({ request }))

export function GET(request: Request) {
  return handle(request)
}

export default {
  fetch(request: Request) {
    return handle(request)
  },
}
