/**
 * PostHog as analytics.ts loads it, lazily (P4): the slim build plus only
 * the extensions `posthogOptions` turns on (flags, autocapture with dead
 * clicks and pageviews, replay). The default build also carries surveys,
 * tours, the toolbar, experiments, error tracking, logs and more, none of
 * which this config runs. Static imports here, so the bundler keeps only
 * the named extension bundles.
 */
import posthog from 'posthog-js/dist/module.slim'
import {
  AnalyticsExtensions,
  FeatureFlagsExtensions,
  SessionReplayExtensions,
} from 'posthog-js/dist/extension-bundles'
// rrweb, bundled: `disable_external_dependency_loading` stops PostHog
// fetching it from its CDN.
import 'posthog-js/dist/recorder'

export const extensionClasses = {
  ...FeatureFlagsExtensions,
  ...AnalyticsExtensions,
  ...SessionReplayExtensions,
}

export default posthog
