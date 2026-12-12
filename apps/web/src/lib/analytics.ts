/**
 * Product analytics (docs/analytics.md): PostHog EU cloud, anonymous and
 * cookieless. Nothing here knows who anyone is:
 * - `persistence: 'memory'`, so no cookie or storage, and every page load
 *   is a new anonymous visitor;
 * - `person_profiles: 'never'` and no `identify`, ever;
 * - properties pass {@link cleanProperties}: a fixed set of names, and
 *   short id-like values only, so no email, title, handle or words;
 * - URLs are reduced to their route ({@link routeOfPath}), so a share
 *   slug, look id or public handle never leaves the browser;
 * - replay masks every input and all text.
 *
 * With no `VITE_POSTHOG_KEY`, or with Do Not Track / Global Privacy
 * Control on, nothing loads and every call is a no-op.
 */

export type AnalyticsEnv = {
  VITE_POSTHOG_KEY?: string
  VITE_POSTHOG_HOST?: string
  /** Dev server only: record events in the page instead of sending them. */
  VITE_ANALYTICS_DEBUG?: string
  DEV?: boolean
  [name: string]: unknown
}

export const DEFAULT_POSTHOG_HOST = 'https://eu.i.posthog.com'

/** True when this build has a PostHog key (the privacy page says so). */
export const PRODUCT_ANALYTICS = Boolean((import.meta.env?.VITE_POSTHOG_KEY as string | undefined)?.trim())

export type AnalyticsValue = string | number | boolean

export type AnalyticsProperties = Record<string, AnalyticsValue | null | undefined>

/** The only property names an event may carry. */
export const ALLOWED_PROPERTIES = [
  'action',
  // Who can find a publish (link, public); was sent but dropped until 9 Dec.
  'audience',
  'backdrop',
  'bucket',
  'count',
  'entry',
  'face',
  'fabric',
  'figure',
  'finish',
  'format',
  'garment',
  'kind',
  // A publish's licence: all_rights_reserved, cc_by_4, cc_by_nc_4.
  'licence',
  'method',
  'neck',
  'panel',
  'pattern',
  'preset',
  'rating',
  // Why a drawn garment was refused (`sketch_refused`): the refusal's code, never its message.
  'reason',
  'result',
  'route',
  'seconds',
  'shots',
  'sizes',
  'source',
  'step',
  'surface',
  'tool',
  'via',
  'view',
  'words',
  'sketch',
] as const

const ALLOWED = new Set<string>(ALLOWED_PROPERTIES)

/**
 * The growth-loop events (docs/analytics.md): shared → visited → made
 * their own, and how people find Compare two and the download files.
 * - `compare_opened` (`source`: vote_header, promo)
 * - `compare_promo_dismissed`
 * - `make_your_own_clicked` (`source`: share_page)
 * - `download_info_opened` (`kind`: png, glb, pdf, svg, dxf)
 */
export const GROWTH_EVENTS = [
  'compare_opened',
  'compare_promo_dismissed',
  'make_your_own_clicked',
  'download_info_opened',
] as const

export type GrowthEvent = (typeof GROWTH_EVENTS)[number]

/**
 * This or that (`/m/:slug`), Tuesday's funnel: made → viewed → picked →
 * shared → made their own. Never the matchup's slug or a design's title.
 * - `matchup_created` (`source`: compare, share_page)
 * - `matchup_viewed` (`result`: open, ended; `step`: signed_in, signed_out)
 * - `matchup_picked` (`via`: tap, button, after_sign_in)
 * - `matchup_shared` (`via`: device, copy, x, whatsapp, pinterest, facebook)
 * - `matchup_make_your_own` (`source`: matchup)
 */
export const MATCHUP_EVENTS = [
  'matchup_created',
  'matchup_viewed',
  'matchup_picked',
  'matchup_shared',
  'matchup_make_your_own',
] as const

export type MatchupEvent = (typeof MATCHUP_EVENTS)[number]

/**
 * The virtual shoot pilot (FLV2-09, `VITE_FLP_SHOOT`): whether a render set
 * beside the flat artwork is useful to a designer. Never the design.
 * - `shoot_taken` (`shots`: how many; `backdrop`: its id; `figure`: a body preset id, or none)
 * - `shoot_rated` (`rating`: useful, needs_realism, not_useful)
 */
export const SHOOT_EVENTS = ['shoot_taken', 'shoot_rated'] as const

export type ShootEvent = (typeof SHOOT_EVENTS)[number]

/**
 * The landing demo (docs/analytics.md): what visitors do with the tee on
 * the home page, and which Start creating they follow. Never the word they
 * typed, a colour or where they drew.
 * - `landing_demo_used` (`action`: drew, graphic_added, logo_moved,
 *   logo_resized, logo_removed, word_typed), once per action per page load
 * - `landing_cta_clicked` (`source`: hero, strip, final, header, footer)
 */
export const LANDING_EVENTS = ['landing_demo_used', 'landing_cta_clicked'] as const

export type LandingEvent = (typeof LANDING_EVENTS)[number]

/**
 * Friction this round's client feedback exposed (11 Dec), each a moment a
 * first-time designer got stuck:
 * - `sketch_refused` (`reason`: the refusal's code, such as crosses-itself)
 * - `draw_on_orbit`: a drag on the 3D garment with Draw on and the view on
 *   Orbit, by mouse, which turns it instead of drawing
 * - `text_place_abandoned`: a word typed with Tap to place on, then left
 *   without placing it
 * - `backdrop_picked` (`backdrop`: its id)
 */
export const FRICTION_EVENTS = ['sketch_refused', 'draw_on_orbit', 'text_place_abandoned', 'backdrop_picked'] as const

export type FrictionEvent = (typeof FRICTION_EVENTS)[number]

/**
 * The guided first run (12 Dec, client feedback Phase 3): whether people
 * walk the tools with Next, and where they leave the walk.
 * - `tool_next_pressed` (`source`: the tool it was pressed in; `tool`: the
 *   tool it opened). Tool ids are the rail's: garment, cloth, draw, text,
 *   graphics, upload, trims, publish.
 */
export const GUIDE_EVENTS = ['tool_next_pressed'] as const

export type GuideEvent = (typeof GUIDE_EVENTS)[number]

/** A catalogue id or enum value: no spaces, no `@`, nothing long. */
const ID_LIKE = /^[a-z0-9][a-z0-9_.:-]{0,39}$/i

/** The values `routeOfPath` gives: `/`, `/studio`, `/s/:slug`, `/:other`. */
const ROUTE_LIKE = /^\/[a-z0-9_:/-]{0,40}$/i

/**
 * Keeps known names with id-like or numeric values and drops the rest, so
 * a caller's slip can't send an email, a design title or a word.
 */
export function cleanProperties({ properties }: { properties?: AnalyticsProperties }) {
  const clean: Record<string, AnalyticsValue> = {}

  for (const [key, value] of Object.entries(properties ?? {})) {
    if (!ALLOWED.has(key)) {
      continue
    }

    // A path is sent as its route, so a slug, look id or handle never is.
    if (key === 'route') {
      if (typeof value === 'string' && value.startsWith('/')) {
        const route = routeOfPath({ pathname: value })

        if (ROUTE_LIKE.test(route)) {
          clean.route = route
        }
      }

      continue
    }

    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      clean[key] = value
    } else if (typeof value === 'string' && ID_LIKE.test(value) && !value.includes('@')) {
      clean[key] = value
    }
  }

  return clean
}

/** The site's routes; a path with an id in it is reported by its pattern. */
const STATIC_ROUTES = new Set([
  '/',
  '/account-deleted',
  '/create',
  '/privacy',
  '/ranking',
  '/sign-in',
  '/soon',
  '/studio',
  '/terms',
  '/vote',
])

const DYNAMIC_ROUTES: Array<[RegExp, string]> = [
  [/^\/s\/[^/]+\/?$/, '/s/:slug'],
  [/^\/m\/[^/]+\/?$/, '/m/:slug'],
  [/^\/look\/[^/]+\/?$/, '/look/:lookId'],
  [/^\/u\/[^/]+\/?$/, '/u/:handle'],
]

/** A pathname as its route, never with the id, query or hash in it. */
export function routeOfPath({ pathname }: { pathname: string }) {
  const path = pathname.split(/[?#]/)[0] || '/'
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path

  if (STATIC_ROUTES.has(trimmed)) {
    return trimmed
  }

  return DYNAMIC_ROUTES.find(([pattern]) => pattern.test(trimmed))?.[1] ?? '/:other'
}

const URL_PROPERTIES = ['$current_url', '$initial_current_url', '$session_entry_url']
const PATH_PROPERTIES = ['$pathname', '$initial_pathname', '$session_entry_pathname']
const DROPPED_PROPERTIES = [
  '$referrer',
  '$referring_domain',
  '$initial_referrer',
  '$initial_referring_domain',
  '$session_entry_referrer',
  '$session_entry_referring_domain',
  '$ip',
  '$el_text',
  // The page title can name a design (a share page's title is its title).
  'title',
  '$title',
]

type CaptureLike = { event: string; properties: Record<string, unknown>; $set?: unknown; $set_once?: unknown }

/**
 * The last step before an event leaves (`before_send`): every URL becomes
 * its route on this origin, referrers and IP go, person updates go, and
 * autocapture keeps the element path but no text or attributes.
 */
export function scrubEvent<T extends CaptureLike>(event: T | null): T | null {
  if (!event) {
    return null
  }

  const properties: Record<string, unknown> = { ...event.properties }

  for (const key of URL_PROPERTIES) {
    if (typeof properties[key] === 'string') {
      try {
        const url = new URL(properties[key] as string)
        properties[key] = `${url.origin}${routeOfPath({ pathname: url.pathname })}`
      } catch {
        delete properties[key]
      }
    }
  }

  for (const key of PATH_PROPERTIES) {
    if (typeof properties[key] === 'string') {
      properties[key] = routeOfPath({ pathname: properties[key] as string })
    }
  }

  for (const key of DROPPED_PROPERTIES) {
    delete properties[key]
  }

  if (typeof properties.$pathname === 'string') {
    properties.route = properties.$pathname
  }

  const { $set: _set, $set_once: _setOnce, ...rest } = event
  return { ...rest, properties } as T
}

/** Do Not Track or Global Privacy Control: either one means no analytics. */
export function prefersNoTracking({
  navigator: nav = globalThis.navigator,
  window: win = globalThis.window as unknown as { doNotTrack?: string } | undefined,
}: {
  navigator?: Partial<Navigator> & { globalPrivacyControl?: boolean; msDoNotTrack?: string }
  window?: { doNotTrack?: string } | undefined
} = {}) {
  const dnt = nav?.doNotTrack ?? win?.doNotTrack ?? nav?.msDoNotTrack
  return dnt === '1' || dnt === 'yes' || nav?.globalPrivacyControl === true
}

/**
 * True on the dev server with `VITE_ANALYTICS_DEBUG=true`: events are
 * cleaned exactly as for PostHog, then kept in the page
 * (`window.__flvAnalytics`) and logged, and nothing is sent. Never in a
 * build, so a deployment can't end up recording instead of sending.
 */
export function analyticsDebug({ env }: { env: AnalyticsEnv }) {
  return env.DEV === true && env.VITE_ANALYTICS_DEBUG === 'true'
}

/** The key and host, or null when analytics is off. */
export function analyticsConfig({ env }: { env: AnalyticsEnv }) {
  if (analyticsDebug({ env })) {
    return { key: 'debug', host: 'memory', debug: true as const }
  }

  const key = env.VITE_POSTHOG_KEY?.trim()

  if (!key) {
    return null
  }

  return { key, host: env.VITE_POSTHOG_HOST?.trim() || DEFAULT_POSTHOG_HOST, debug: false as const }
}

export type RecordedEvent = { name: string; properties: Record<string, AnalyticsValue>; at: number }

/** The debug client: what PostHog would have been given, kept in the page. */
export function memoryClient({ target = globalThis as { __flvAnalytics?: RecordedEvent[] } } = {}): Client {
  const events = (target.__flvAnalytics ??= [])

  return {
    capture: (name, properties = {}) => {
      const event = scrubEvent({ event: name, properties: { ...properties, $pathname: globalThis.location?.pathname ?? '/' } })

      if (event) {
        events.push({ name, properties: event.properties as Record<string, AnalyticsValue>, at: Date.now() })
        console.debug('[analytics]', name, event.properties)
      }
    },
  }
}

/** The init options; exported so the privacy settings are tested. */
export function posthogOptions({ host }: { host: string }) {
  return {
    api_host: host,
    // Anonymous and cookieless.
    persistence: 'memory' as const,
    person_profiles: 'never' as const,
    save_referrer: false,
    respect_dnt: true,
    mask_personal_data_properties: true,
    property_denylist: ['$ip', '$referrer', '$referring_domain'],
    // Clicks and pageviews (per route, see before_send), rage and dead clicks.
    autocapture: { capture_copied_text: false },
    mask_all_text: true,
    mask_all_element_attributes: true,
    rageclick: true,
    capture_dead_clicks: true,
    capture_pageview: 'history_change' as const,
    capture_pageleave: true,
    // Replay: layout, clicks and movement only.
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: '*',
      recordHeaders: false,
      recordBody: false,
    },
    // Nothing else: errors have their own tunnel (O1), vitals their counts (P4).
    capture_exceptions: false,
    capture_performance: false,
    disable_surveys: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    before_send: scrubEvent,
  }
}

type Client = {
  capture: (event: string, properties?: Record<string, AnalyticsValue>) => void
}

let client: Client | null = null
let starting = false
const queue: Array<[string, Record<string, AnalyticsValue>]> = []
const QUEUE_LIMIT = 100

/**
 * Sends one event to PostHog, if analytics is on. Before PostHog has
 * loaded, events wait (up to a hundred); when it's off, they're dropped.
 */
export function capture({ name, properties }: { name: string; properties?: AnalyticsProperties }) {
  const clean = cleanProperties({ properties })

  if (client) {
    client.capture(name, clean)
  } else if (starting && queue.length < QUEUE_LIMIT) {
    queue.push([name, clean])
  }
}

/** True once analytics is starting or running (tests, friction signals). */
export function analyticsActive() {
  return starting || client !== null
}

/**
 * Loads PostHog when a key is set and the browser hasn't asked not to be
 * tracked. The library and its recorder load only then, from this site's
 * own bundle, and only after `wait` (the page has settled, so the download
 * doesn't compete with the page's own). Events captured meanwhile queue.
 */
export async function startAnalytics({
  env,
  load = loadPosthog,
  wait,
}: {
  env: AnalyticsEnv
  load?: typeof loadPosthog
  wait?: () => Promise<unknown>
}) {
  const config = analyticsConfig({ env })

  if (!config || starting || client || typeof window === 'undefined' || prefersNoTracking()) {
    return false
  }

  starting = true

  try {
    await wait?.()
    client = config.debug ? memoryClient() : await load({ key: config.key, host: config.host })
  } catch {
    client = null
  } finally {
    starting = false
  }

  for (const [name, properties] of queue.splice(0)) {
    client?.capture(name, properties)
  }

  return client !== null
}

async function loadPosthog({ key, host }: { key: string; host: string }): Promise<Client> {
  const { default: posthog, extensionClasses } = await import('./posthog-bundle.ts')
  posthog.init(key, {
    ...(posthogOptions({ host }) as Parameters<typeof posthog.init>[1]),
    __extensionClasses: extensionClasses,
  })
  return posthog
}

/** Tests only: back to a fresh page load. */
export function resetAnalyticsForTests() {
  client = null
  starting = false
  queue.length = 0
}
