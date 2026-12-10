import { describe, expect, test } from 'vitest'

import { IGNORE_SPANS, scrubEvent, scrubSpan, scrubUrl, sentryDsn, sentryOptions } from './sentry-config'

const DSN = 'https://pub@o1.ingest.de.sentry.io/77'

describe('the Sentry SDK setup', () => {
  test('is on only in a production build with a valid DSN', () => {
    expect(sentryDsn({ env: { PROD: true, VITE_SENTRY_DSN: DSN } })).toBe(DSN)
    expect(sentryDsn({ env: { PROD: false, VITE_SENTRY_DSN: DSN } })).toBeNull()
    expect(sentryDsn({ env: { PROD: true } })).toBeNull()
    expect(sentryDsn({ env: { PROD: true, VITE_SENTRY_DSN: 'http://pub@o1.ingest.sentry.io/77' } })).toBeNull()
  })

  test('sends through this site, without personal data, replaying only around errors', () => {
    const options = sentryOptions({ dsn: DSN, env: { VITE_SENTRY_RELEASE: 'abc123', VITE_SENTRY_ENVIRONMENT: 'preview' }, replay: true })
    expect(options).toMatchObject({
      tunnel: '/api/errors',
      release: 'abc123',
      environment: 'preview',
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0.1,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 1,
    })
    expect(sentryOptions({ dsn: DSN, env: {}, replay: false }).replaysOnErrorSampleRate).toBe(0)
  })

  test('URLs lose identifiers and query strings', () => {
    expect(scrubUrl('/s/my-shared-look?ref=x')).toBe('/s/:slug')
    expect(scrubUrl('https://ref.supabase.co/rest/v1/designs/0b5c3c2e-3a7e-4c3a-9a7e-2f0a1b2c3d4e?select=*')).toBe('https://ref.supabase.co/rest/v1/designs/:id')
  })

  test('events lose emails, tokens, IDs, the user and console breadcrumbs’ text', () => {
    const event = scrubEvent({
      message: 'failed for someone@example.com',
      transaction: '/look/abc123def456ghi789',
      request: { url: 'https://site.example/s/secret-slug?code=123', query_string: 'code=123', cookies: { a: 'b' }, headers: { 'User-Agent': 'UA', Cookie: 'x' } },
      exception: { values: [{ value: 'design 0b5c3c2e-3a7e-4c3a-9a7e-2f0a1b2c3d4e not found' }] },
      breadcrumbs: [{ message: 'token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpM', data: { url: '/api/flp/designs/0b5c3c2e-3a7e-4c3a-9a7e-2f0a1b2c3d4e?x=1' } }],
      spans: [{ description: 'GET /api/flp/designs/0b5c3c2e-3a7e-4c3a-9a7e-2f0a1b2c3d4e?x=1', data: { 'http.url': '/s/a-slug' } }],
      user: { email: 'someone@example.com' },
    })

    expect(JSON.stringify(event)).not.toMatch(/someone@|0b5c3c2e|secret-slug|code=|eyJhbGci|Cookie/)
    expect(event.user).toBeUndefined()
    expect(event.request?.url).toBe('https://site.example/s/:slug')
    expect(event.spans?.[0]?.description).toBe('GET /api/flp/designs/:id')
  })

  test('streamed spans lose identifiers in their name and URL attributes (beta audit P2-3)', () => {
    const span = scrubSpan({
      name: 'GET /api/flp/public/midnight-bold-e0jx/remix',
      attributes: {
        'url.full': { value: 'https://beta.example/api/flp/public/midnight-bold-e0jx/remix?token=SECRET123', type: 'string' },
        'url.path': '/api/flp/public/u/someone-handle',
        'http.response.status_code': { value: 200, type: 'integer' },
        'sentry.op': { value: 'http.client', type: 'string' },
        note: 'for someone@example.com',
      },
    })

    expect(JSON.stringify(span)).not.toMatch(/midnight-bold|someone|SECRET123/)
    expect(span.name).toBe('GET /api/flp/public/:slug/remix')
    expect(span.attributes['url.full']).toEqual({ value: 'https://beta.example/api/flp/public/:slug/remix', type: 'string' })
    expect(span.attributes['url.path']).toBe('/api/flp/public/u/:handle')
    expect(span.attributes['http.response.status_code']).toEqual({ value: 200, type: 'integer' })
    expect(span.attributes['sentry.op']).toEqual({ value: 'http.client', type: 'string' })
  })

  test('URLs of designs, profiles and matchups name the page, not the thing', () => {
    expect(scrubUrl('/api/flp/designs/0b5c3c2e-3a7e-4c3a-9a7e-2f0a1b2c3d4e/versions')).toBe('/api/flp/designs/:id/versions')
    expect(scrubUrl('/u/someone-handle')).toBe('/u/:handle')
    expect(scrubUrl('/m/head-to-head-x1')).toBe('/m/:slug')
    expect(scrubUrl('/api/flp/public/matchups/head-to-head-x1/card')).toBe('/api/flp/public/matchups/:slug/card')
  })

  test('scrubs spans as they stream, and leaves out one span per loaded file', () => {
    const options = sentryOptions({ dsn: DSN, env: {}, replay: false })
    const span = options.beforeSendSpan({ name: 'GET /s/a-shared-slug', attributes: {} })

    expect(span.name).toBe('GET /s/:slug')
    expect(options.ignoreSpans).toEqual(IGNORE_SPANS)
    expect(IGNORE_SPANS.some(({ op }) => op.test('resource.script'))).toBe(true)
    expect(IGNORE_SPANS.some(({ op }) => op.test('http.client'))).toBe(false)
    // Ignored with span streaming, and the SDK warns when it is set.
    expect(options).not.toHaveProperty('beforeSendTransaction')
  })
})
