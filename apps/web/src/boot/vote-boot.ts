// Vote's boot script: built on its own by scripts/prerender-landing.mjs and
// loaded from dist/vote.html beside the app's entry (src/lib/vote-boot-feed.ts).
import { startBootFeed } from '../lib/vote-boot-feed'

startBootFeed({ win: window })
