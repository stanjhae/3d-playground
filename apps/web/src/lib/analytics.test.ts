import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  DEFAULT_POSTHOG_HOST,
  FRICTION_EVENTS,
  GROWTH_EVENTS,
  GUIDE_EVENTS,
  LANDING_EVENTS,
  MATCHUP_EVENTS,
  SHOOT_EVENTS,
  analyticsActive,
  type RecordedEvent,
  analyticsConfig,
  analyticsDebug,
  capture,
  memoryClient,
  cleanProperties,
  posthogOptions,
  prefersNoTracking,
  resetAnalyticsForTests,
  routeOfPath,
  scrubEvent,
  startAnalytics,
} from './analytics'
import { track, trackBackdropPicked, trackFabricImported } from './assumption-events'

const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }))

beforeEach(() => {
  resetAnalyticsForTests()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function fakeLoad() {
  const sent: Array<[string, unknown]> = []
  const load = vi.fn(async (_options: { key: string; host: string }) => ({ capture: (name: string, properties?: unknown) => void sent.push([name, properties]) }))
  return { sent, load }
}

describe('analyticsConfig', () => {
  test('off without a key', () => {
    expect(analyticsConfig({ env: {} })).toBeNull()
    expect(analyticsConfig({ env: { VITE_POSTHOG_KEY: '  ' } })).toBeNull()
  })

  test('EU cloud unless a host is set', () => {
    expect(analyticsConfig({ env: { VITE_POSTHOG_KEY: 'phc_test' } })).toEqual({ key: 'phc_test', host: DEFAULT_POSTHOG_HOST, debug: false })
    expect(DEFAULT_POSTHOG_HOST).toBe('https://eu.i.posthog.com')
    expect(analyticsConfig({ env: { VITE_POSTHOG_KEY: 'k', VITE_POSTHOG_HOST: 'https://x.example' } })?.host).toBe('https://x.example')
  })
})

describe('debug recorder (dev server only)', () => {
  test('only on the dev server with the flag, never in a build', () => {
    expect(analyticsDebug({ env: { DEV: true, VITE_ANALYTICS_DEBUG: 'true' } })).toBe(true)
    expect(analyticsDebug({ env: { DEV: false, VITE_ANALYTICS_DEBUG: 'true' } })).toBe(false)
    expect(analyticsDebug({ env: { DEV: true } })).toBe(false)
    expect(analyticsConfig({ env: { DEV: false, VITE_ANALYTICS_DEBUG: 'true' } })).toBeNull()
  })

  test('records cleaned, scrubbed events in the page and loads nothing', async () => {
    const { load } = fakeLoad()
    const target: { __flvAnalytics?: RecordedEvent[] } = {}
    vi.stubGlobal('location', { pathname: '/s/secret-slug' })
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    const client = memoryClient({ target })
    client.capture('vote_cast', { step: 'share' })
    expect(target.__flvAnalytics?.[0]).toMatchObject({ name: 'vote_cast', properties: { step: 'share', route: '/s/:slug' } })
    expect(JSON.stringify(target.__flvAnalytics)).not.toContain('secret-slug')
    expect(await startAnalytics({ env: { DEV: true, VITE_ANALYTICS_DEBUG: 'true' }, load })).toBe(true)
    expect(load).not.toHaveBeenCalled()
  })
})

describe('no key: a no-op', () => {
  test('nothing loads and nothing is sent to PostHog', async () => {
    const { sent, load } = fakeLoad()
    expect(await startAnalytics({ env: {}, load })).toBe(false)
    expect(load).not.toHaveBeenCalled()
    expect(analyticsActive()).toBe(false)

    capture({ name: 'tool_opened', properties: { tool: 'text' } })
    await track({ name: 'undo' })
    expect(sent).toEqual([])
  })

  test('the assumption counts still go to /api/events, unchanged', async () => {
    await track({ name: 'design_created' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/events')
    expect(JSON.parse(init.body as string)).toEqual({ name: 'design_created' })
  })

  test('studio-only events never reach /api/events', async () => {
    await track({ name: 'tool_opened', properties: { tool: 'text' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('track() fan-out with a key', () => {
  test('sends every event to PostHog, and counted ones to /api/events too', async () => {
    const { sent, load } = fakeLoad()
    expect(await startAnalytics({ env: { VITE_POSTHOG_KEY: 'phc_test' }, load })).toBe(true)
    expect(load).toHaveBeenCalledWith({ key: 'phc_test', host: DEFAULT_POSTHOG_HOST })

    await track({ name: 'publish_succeeded' })
    await track({ name: 'garment_picked', properties: { garment: 'tee' } })

    expect(sent).toEqual([
      ['publish_succeeded', {}],
      ['garment_picked', { garment: 'tee' }],
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ name: 'publish_succeeded' })
  })

  test('a fabric import sends only its outcome, to PostHog alone', async () => {
    const { sent, load } = fakeLoad()
    await startAnalytics({ env: { VITE_POSTHOG_KEY: 'phc_test' }, load })

    await trackFabricImported({ result: 'upload_failed' })
    await trackFabricImported({ result: 'imported' })

    expect(sent).toEqual([
      ['fabric_imported', { result: 'upload_failed' }],
      ['fabric_imported', { result: 'imported' }],
    ])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a backdrop picked sends its id only, to PostHog alone', async () => {
    const { sent, load } = fakeLoad()
    await startAnalytics({ env: { VITE_POSTHOG_KEY: 'phc_test' }, load })

    await trackBackdropPicked({ backdrop: 'sky' })
    await trackBackdropPicked({ backdrop: 'My holiday photo.jpg' })

    expect(sent).toEqual([
      ['backdrop_picked', { backdrop: 'sky' }],
      ['backdrop_picked', {}],
    ])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('events before PostHog loads wait, then go in order', async () => {
    const { sent, load } = fakeLoad()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const started = startAnalytics({
      env: { VITE_POSTHOG_KEY: 'phc_test' },
      load: async (options) => {
        await gate
        return load(options)
      },
    })

    capture({ name: 'step_viewed', properties: { step: 'select' } })
    capture({ name: 'undo' })
    expect(sent).toEqual([])
    release()
    await started
    expect(sent.map(([name]) => name)).toEqual(['step_viewed', 'undo'])
  })

  test('PostHog downloads only after the page settles; events from before then queue (beta audit P1-3)', async () => {
    const { sent, load } = fakeLoad()
    let settle: () => void = () => {}
    const settled = new Promise<void>((resolve) => (settle = resolve))
    const started = startAnalytics({ env: { VITE_POSTHOG_KEY: 'phc_test' }, load, wait: () => settled })

    capture({ name: 'step_viewed', properties: { step: 'select' } })
    await Promise.resolve()
    expect(load).not.toHaveBeenCalled()
    expect(analyticsActive()).toBe(true)

    settle()
    expect(await started).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([['step_viewed', { step: 'select' }]])
  })

  test('Do Not Track: nothing loads', async () => {
    vi.stubGlobal('navigator', { doNotTrack: '1' })
    const { load } = fakeLoad()
    expect(await startAnalytics({ env: { VITE_POSTHOG_KEY: 'phc_test' }, load })).toBe(false)
    expect(load).not.toHaveBeenCalled()
  })

  test('a failed load leaves analytics off', async () => {
    const ok = await startAnalytics({
      env: { VITE_POSTHOG_KEY: 'phc_test' },
      load: async () => {
        throw new Error('blocked')
      },
    })
    expect(ok).toBe(false)
    expect(analyticsActive()).toBe(false)
  })
})

describe('no PII', () => {
  test('only known names with id-like values pass', () => {
    expect(
      cleanProperties({
        properties: {
          tool: 'text',
          garment: 'tee',
          count: 3,
          sketch: true,
          email: 'a@b.co',
          title: 'My jacket',
          step: 'person@example.com',
          fabric: 'Summer linen for Sam',
          face: 'x'.repeat(41),
          route: '/s/:slug',
          seconds: Number.NaN,
        },
      }),
    ).toEqual({ tool: 'text', garment: 'tee', count: 3, sketch: true, route: '/s/:slug' })
  })

  test('a route property is sent as its route, never the slug, handle or query in it', () => {
    const route = (value: string) => cleanProperties({ properties: { route: value } }).route
    expect(route('/s/crop-top-b1ct')).toBe('/s/:slug')
    expect(route('/u/sam-smith')).toBe('/u/:handle')
    expect(route('/look/abc?email=a@b.co#x')).toBe('/look/:lookId')
    expect(route('/studio')).toBe('/studio')
    expect(route('/somewhere/else/entirely')).toBe('/:other')
    expect(route('studio')).toBeUndefined()
    expect(route('a@b.co')).toBeUndefined()
  })

  test('a refused sketch keeps its reason code, never its message', () => {
    expect(cleanProperties({ properties: { reason: 'crosses-itself' } })).toEqual({ reason: 'crosses-itself' })
    expect(cleanProperties({ properties: { reason: 'The outline crosses over itself here.' } })).toEqual({})
  })

  test('the landing and friction events carry only allowlisted, id-like properties', () => {
    expect(LANDING_EVENTS).toEqual(['landing_demo_used', 'landing_cta_clicked'])
    expect(FRICTION_EVENTS).toEqual(['sketch_refused', 'draw_on_orbit', 'text_place_abandoned', 'backdrop_picked'])
    expect(cleanProperties({ properties: { action: 'word_typed', source: 'strip' } })).toEqual({ action: 'word_typed', source: 'strip' })
    // The visitor's word never rides along, whatever it is called.
    expect(cleanProperties({ properties: { action: 'word_typed', word: 'HELLO', content: 'HELLO', text: 'HELLO' } })).toEqual({
      action: 'word_typed',
    })
  })

  test('Next in the guided first run sends the tool it left and the one it opened, by rail id', () => {
    expect(GUIDE_EVENTS).toEqual(['tool_next_pressed'])
    expect(cleanProperties({ properties: { source: 'cloth', tool: 'draw' } })).toEqual({ source: 'cloth', tool: 'draw' })
    expect(cleanProperties({ properties: { from: 'cloth', to: 'draw' } })).toEqual({})
  })

  test('a publish keeps its audience and licence', () => {
    expect(cleanProperties({ properties: { audience: 'public', licence: 'cc_by_nc_4' } })).toEqual({
      audience: 'public',
      licence: 'cc_by_nc_4',
    })
  })

  test('feedback keeps where it was opened from', () => {
    expect(cleanProperties({ properties: { entry: 'menu' } })).toEqual({ entry: 'menu' })
  })

  test('the growth-loop events keep their properties, and a share keeps which network', () => {
    expect(cleanProperties({ properties: { source: 'promo' } })).toEqual({ source: 'promo' })
    expect(cleanProperties({ properties: { kind: 'dxf' } })).toEqual({ kind: 'dxf' })
    expect(cleanProperties({ properties: { source: 'share_page', via: 'whatsapp' } })).toEqual({
      source: 'share_page',
      via: 'whatsapp',
    })
    expect(new Set(GROWTH_EVENTS).size).toBe(GROWTH_EVENTS.length)
  })

  test('the matchup funnel keeps its properties, never the slug', () => {
    expect(cleanProperties({ properties: { source: 'compare' } })).toEqual({ source: 'compare' })
    expect(cleanProperties({ properties: { result: 'ended', step: 'signed_out' } })).toEqual({ result: 'ended', step: 'signed_out' })
    expect(cleanProperties({ properties: { via: 'after_sign_in' } })).toEqual({ via: 'after_sign_in' })
    expect(cleanProperties({ properties: { slug: 'k3f9mn2p' } })).toEqual({})
    expect(MATCHUP_EVENTS).toEqual(['matchup_created', 'matchup_viewed', 'matchup_picked', 'matchup_shared', 'matchup_make_your_own'])
  })

  test('the virtual shoot keeps its counts and ids, never the design', () => {
    expect(cleanProperties({ properties: { shots: 5, backdrop: 'warm-grey', figure: 'atelier-tall-female' } })).toEqual({
      shots: 5,
      backdrop: 'warm-grey',
      figure: 'atelier-tall-female',
    })
    expect(cleanProperties({ properties: { rating: 'needs_realism' } })).toEqual({ rating: 'needs_realism' })
    expect(cleanProperties({ properties: { figure: 'Tall · Female' } })).toEqual({})
    expect(SHOOT_EVENTS).toEqual(['shoot_taken', 'shoot_rated'])
  })

  test('routes, never ids', () => {
    expect(routeOfPath({ pathname: '/' })).toBe('/')
    expect(routeOfPath({ pathname: '/studio/' })).toBe('/studio')
    expect(routeOfPath({ pathname: '/s/abc123' })).toBe('/s/:slug')
    expect(routeOfPath({ pathname: '/m/k3f9mn2p' })).toBe('/m/:slug')
    expect(routeOfPath({ pathname: '/u/someone' })).toBe('/u/:handle')
    expect(routeOfPath({ pathname: '/look/42' })).toBe('/look/:lookId')
    expect(routeOfPath({ pathname: '/what/ever' })).toBe('/:other')
    expect(routeOfPath({ pathname: '/create?design=abc#x' })).toBe('/create')
  })

  test('before_send reduces URLs to routes and drops referrers, IP and person updates', () => {
    const event = scrubEvent({
      event: '$pageview',
      properties: {
        $current_url: 'https://flv.example/u/someone?ref=mail#top',
        $pathname: '/u/someone',
        $initial_current_url: 'https://flv.example/s/slug-1',
        $referrer: 'https://mail.example/inbox/123',
        $referring_domain: 'mail.example',
        $ip: '1.2.3.4',
        title: 'Summer jacket by Sam · Fashion Leader Vote',
        tool: 'text',
      },
      $set: { email: 'a@b.co' },
      $set_once: { name: 'x' },
    })

    expect(event).toEqual({
      event: '$pageview',
      properties: {
        $current_url: 'https://flv.example/u/:handle',
        $pathname: '/u/:handle',
        $initial_current_url: 'https://flv.example/s/:slug',
        route: '/u/:handle',
        tool: 'text',
      },
    })
    expect(scrubEvent(null)).toBeNull()
  })

  test('the PostHog options: memory only, no person profiles, inputs and text masked', () => {
    const options = posthogOptions({ host: DEFAULT_POSTHOG_HOST })
    expect(options.persistence).toBe('memory')
    expect(options.person_profiles).toBe('never')
    expect(options.respect_dnt).toBe(true)
    expect(options.session_recording.maskAllInputs).toBe(true)
    expect(options.session_recording.maskTextSelector).toBe('*')
    expect(options.mask_all_text).toBe(true)
    expect(options.mask_all_element_attributes).toBe(true)
    expect(options.autocapture).toEqual({ capture_copied_text: false })
    expect(options.rageclick).toBe(true)
    expect(options.before_send).toBe(scrubEvent)
    expect(options.disable_external_dependency_loading).toBe(true)
  })

  test('Do Not Track and Global Privacy Control', () => {
    expect(prefersNoTracking({ navigator: {}, window: {} })).toBe(false)
    expect(prefersNoTracking({ navigator: { doNotTrack: '1' }, window: {} })).toBe(true)
    expect(prefersNoTracking({ navigator: {}, window: { doNotTrack: '1' } })).toBe(true)
    expect(prefersNoTracking({ navigator: { globalPrivacyControl: true }, window: {} })).toBe(true)
  })
})
