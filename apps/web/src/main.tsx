import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/outfit/300.css'
import '@fontsource/outfit/400.css'
import '@fontsource/roboto-slab/700.css'
import '@fontsource/oswald/600.css'
import '@fontsource/pacifico/400.css'
import '@fontsource/sedgwick-ave/400.css'
import '@fontsource/space-mono/700.css'
import '@fontsource/unifrakturmaguntia/400.css'
import { RouterProvider, createRouter, isNotFound, isRedirect } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { FeedbackWidget } from './components/feedback/FeedbackWidget'
import { RouteError, RouteNotFound } from './components/ui/RouteFallbacks'
import { RoutePending } from './components/ui/RoutePending'
import { analyticsConfig, prefersNoTracking, startAnalytics } from './lib/analytics'
import { track } from './lib/assumption-events'
import { whenEditorStoreLoads } from './lib/editor-store-handle'
import { createErrorReporter, installWindowHandlers, sendToTunnel } from './lib/error-reporter'
import { sentryDsn } from './lib/sentry-config'
import { installStudioAnalytics, watchErrorMessages } from './lib/studio-analytics'
import { startWebVitals } from './lib/web-vitals'
import { installChunkSkewReload } from './lib/chunk-skew-reload'
import { whenPageSettles } from './lib/page-settled'
import { routeTree } from './routeTree.gen'
import './styles.css'

// A tab left open across a deploy reloads once for the new build's chunks;
// offline, the panel's own Retry handles it (`chunk-skew-reload.ts`).
installChunkSkewReload({
  target: window,
  online: () => navigator.onLine,
  fetch: (url, init) => fetch(url, init),
  storage: () => window.sessionStorage,
  reload: () => window.location.reload(),
})

const router = createRouter({
  routeTree,
  defaultPendingComponent: RoutePending,
  defaultPendingMs: 300,
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: RouteNotFound,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Error reports (O1, docs/alerts.md). Production builds only, so local
// work and dev servers never send anything. With VITE_SENTRY_DSN the
// Sentry SDK takes over once it has loaded (in its own chunk, after the
// page), adding tracing and replays around errors; until then, and
// without it, the small reporter sends to the same /api/errors.
type SentryHandle = Awaited<ReturnType<typeof import('./lib/sentry')['startSentry']>>
let sentry: SentryHandle | null = null
const report = createErrorReporter({
  send: (body) => {
    if (import.meta.env.PROD && !sentry) sendToTunnel(body)
  },
})
installWindowHandlers({ target: window, report })

const dsn = sentryDsn({ env: import.meta.env })

// The first route has loaded (its code and data), or 15 s have passed.
const firstRoute = new Promise<void>((resolve) => {
  const stop = router.subscribe('onResolved', () => {
    stop()
    resolve()
  })
  setTimeout(resolve, 15_000)
})

// The literal env read lets a build without a DSN leave the SDK's chunk out
// altogether (as for the mood board in create.tsx). It loads once the page
// has settled (its first pictures, a studio's garment), as PostHog does:
// started at once, it took Vote's top picture's bandwidth (LCP work, 13 Dec).
if (import.meta.env.VITE_SENTRY_DSN && dsn) {
  void whenPageSettles({ firstRoute })
    .then(() => import('./lib/sentry'))
    .then(({ startSentry }) => {
      sentry = startSentry({ dsn, env: import.meta.env, router, replay: !prefersNoTracking() })
    })
}

// Web Vitals ratings (P4, docs/operations.md), also production only.
if (import.meta.env.PROD) {
  void startWebVitals()
}

// Product analytics (docs/analytics.md): anonymous and cookieless, and
// only when VITE_POSTHOG_KEY is set and the browser doesn't ask not to be
// tracked. Without it, nothing loads and every event is counts only.
if (analyticsConfig({ env: import.meta.env }) && !prefersNoTracking()) {
  // After the first page (and a studio's garment) has loaded: events queue until then.
  void startAnalytics({ env: import.meta.env, wait: () => whenPageSettles({ firstRoute }) })
  const send = (event: Parameters<typeof track>[0]) => void track(event)
  // When a page that edits loads the store, before anything uses it.
  whenEditorStoreLoads((store) =>
    installStudioAnalytics({ store: store as unknown as Parameters<typeof installStudioAnalytics>[0]['store'], track: send }),
  )
  watchErrorMessages({ track: send })
}

/** Router control flow (a redirect or a not-found) is thrown, but isn't a fault. */
function reportReactError({ error, info, mechanism }: { error: unknown; info: { componentStack?: string }; mechanism: string }) {
  if (isRedirect(error) || isNotFound(error)) {
    return
  }

  if (sentry) {
    sentry.reactErrorHandler(error, info)
  } else {
    report({ error, mechanism })
  }
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Missing #root')
}

createRoot(rootElement, {
  // A route's error boundary caught it and showed "Something went wrong".
  onCaughtError(error, info) {
    console.error(error, info.componentStack)
    reportReactError({ error, info, mechanism: 'react-boundary' })
  },
  // Nothing caught it: React unmounted the app.
  onUncaughtError(error, info) {
    console.error(error, info.componentStack)
    reportReactError({ error, info, mechanism: 'react-uncaught' })
  },
}).render(
  <StrictMode>
    <RouterProvider router={router} />
    {/* Every page, outside the routes (MVP validation, docs/testing-kit). */}
    <FeedbackWidget />
  </StrictMode>,
)
