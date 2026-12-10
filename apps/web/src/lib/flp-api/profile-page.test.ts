import { describe, expect, test } from 'vitest'

import type { PublicProfile } from './publication'
import { handleProfilePage, profileCardPath, profileDescription, profileHead, profileTitle } from './profile-page'

const PROFILE: PublicProfile = {
  handle: 'flvtester1130',
  displayName: 'FLV Tester',
  designs: [
    { slug: 'midnight-bold-e0jx', title: 'Midnight Bold', garmentId: 'tee', votes: 1, publishedAt: '2026-12-02T10:00:00Z', image: '/api/flp/public/midnight-bold-e0jx/image?seq=6' },
    { slug: 'oxblood-gown-a1b2', title: 'Oxblood Gown', garmentId: 'gown', votes: 4, publishedAt: '2026-12-03T10:00:00Z', image: '/api/flp/public/oxblood-gown-a1b2/image?seq=9' },
  ],
}

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <title>Fashion Leader Vote</title>
    <meta name="description" content="Site." />
    <meta property="og:title" content="Fashion Leader Vote" />
  </head>
  <body><div id="root"></div><script type="module" src="/assets/index-abc.js"></script></body>
</html>`

describe('profile link preview (benchmark P1-3)', () => {
  test('names the designer with their handle, and counts designs and votes', () => {
    expect(profileTitle({ profile: PROFILE })).toBe('FLV Tester (@flvtester1130)')
    expect(profileTitle({ profile: { ...PROFILE, displayName: null } })).toBe('@flvtester1130')
    expect(profileDescription({ profile: PROFILE })).toBe('2 designs, 5 votes. See their lookbook and vote on Fashion Leader Vote.')
    expect(profileDescription({ profile: { ...PROFILE, designs: [{ ...PROFILE.designs[0]! }] } })).toBe(
      '1 design, 1 vote. See their lookbook and vote on Fashion Leader Vote.',
    )
  })

  test('the picture is the most-voted design’s card, pinned to its version; none without designs', () => {
    expect(profileCardPath({ profile: PROFILE })).toBe('/s/oxblood-gown-a1b2/card.jpg?seq=9')
    expect(profileCardPath({ profile: { ...PROFILE, designs: [] } })).toBeNull()
  })

  test('the head: title, description, canonical, a large card and the site name, escaped', () => {
    const head = profileHead({ origin: 'https://house.test', profile: { ...PROFILE, displayName: '<b>Ada</b> & co' } })

    expect(head).toContain('<title>&lt;b&gt;Ada&lt;/b&gt; &amp; co (@flvtester1130) · Fashion Leader Vote</title>')
    expect(head).toContain('og:description" content="2 designs, 5 votes. See their lookbook and vote on Fashion Leader Vote."')
    expect(head).toContain('<link rel="canonical" href="https://house.test/u/flvtester1130" />')
    expect(head).toContain('og:url" content="https://house.test/u/flvtester1130"')
    expect(head).toContain('og:image" content="https://house.test/s/oxblood-gown-a1b2/card.jpg?seq=9"')
    expect(head).toContain('twitter:card" content="summary_large_image"')
    expect(head).toContain('og:site_name" content="Fashion Leader Vote"')
    expect(head).not.toContain('<b>')
  })

  test('a designer with nothing published gets the site card', () => {
    const head = profileHead({ origin: 'https://house.test', profile: { ...PROFILE, designs: [] } })

    expect(head).toContain('og:image" content="https://house.test/og-default.png"')
    expect(head).toContain('0 designs, 0 votes.')
  })

  test('without a database the page is the plain app, never cached, and the handle is not reflected', async () => {
    const response = await handleProfilePage({
      request: new Request('https://house.test/api/og-profile?handle=%22%3E%3Cscript%3Ex%3C%2Fscript%3E'),
      env: null,
      loadShell: async () => SHELL,
      limiter: async () => ({ allowed: true }),
    })
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(html).toBe(SHELL)
    expect(html).not.toContain('script>x')
  })

  test('over the limit is a 429 with the plain app', async () => {
    const response = await handleProfilePage({
      request: new Request('https://house.test/u/ada'),
      env: null,
      loadShell: async () => SHELL,
      limiter: async () => ({ allowed: false, reason: 'limited', retryAfter: 7 }),
    })

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('7')
  })
})
