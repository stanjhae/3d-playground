import { withErrorReporting } from '../src/lib/error-tunnel.ts'
import { handleMatchupPage } from '../src/lib/flp-api/matchup-page.ts'

const handle = withErrorReporting((request) => handleMatchupPage({ request }))

export function GET(request: Request) {
  return handle(request)
}

export default {
  fetch(request: Request) {
    return handle(request)
  },
}
