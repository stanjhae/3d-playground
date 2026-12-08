import * as Sentry from '@sentry/react'
import type { AnyRouter } from '@tanstack/react-router'

import { sentryOptions } from './sentry-config.ts'

/**
 * The Sentry SDK, loaded in its own chunk by `src/main.tsx` once the page
 * is up, so it adds nothing to the first load. Until it is ready the small
 * reporter (`error-reporter.ts`) covers the page.
 *
 * Session Replay records only around an error, with every text and input
 * masked and images and video blocked: a replay shows the page's layout
 * and clicks, never what anyone typed or designed. The 3D canvas isn't
 * recorded.
 */
export function startSentry({ dsn, env, router, replay }: { dsn: string; env: Record<string, string | boolean | undefined>; router: AnyRouter; replay: boolean }) {
  Sentry.init({
    ...sentryOptions({ dsn, env, replay }),
    integrations: [
      Sentry.tanstackRouterBrowserTracingIntegration(router),
      ...(replay ? [Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true, networkDetailAllowUrls: [] })] : []),
    ],
  } as Sentry.BrowserOptions)

  return { reactErrorHandler: Sentry.reactErrorHandler() }
}
