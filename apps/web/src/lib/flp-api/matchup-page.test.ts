import { describe, expect, test } from 'vitest'

import { MATCHUP_CALL, handleMatchupPage, matchupDescription, matchupHead, matchupTitle } from './matchup-page'

const allow = async () => ({ allowed: true as const })
const shell = async () =>
  '<!doctype html><html><head><title>Fashion Leader Vote</title><meta name="description" content="site" /></head><body><div id="root"></div></body></html>'

describe('the matchup link preview', () => {
  test('the title names both designs', () => {
    expect(matchupTitle({ leftTitle: 'Midnight bloom', rightTitle: 'Sunday tee' })).toBe('This or that? Midnight bloom or Sunday tee')
    expect(matchupTitle({ leftTitle: 'A'.repeat(50), rightTitle: 'B' }).length).toBeLessThan(70)
    expect(matchupTitle({ leftTitle: 'Midnight bloom', rightTitle: null })).toBe(MATCHUP_CALL)
  })

  test('the line asks for a pick, or says it ended', () => {
    expect(matchupDescription({ ended: false })).toMatch(/Two designs, one pick/)
    expect(matchupDescription({ ended: true })).toMatch(/ended/)
  })

  test('the matchup card is a large 1200×630 card; a design’s picture is a small one', () => {
    const preview = {
      slug: 'k3f9mn2p',
      leftTitle: 'Midnight <bloom>',
      rightTitle: 'Sunday tee',
      imageUrl: 'https://flv.test/api/flp/public/matchups/k3f9mn2p/card?v=2.5',
      imageType: 'image/jpeg',
      isCard: true,
    }
    const head = matchupHead({ origin: 'https://flv.test', preview })
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(head).toContain('<meta property="og:image:width" content="1200" />')
    expect(head).toContain('<meta property="og:url" content="https://flv.test/m/k3f9mn2p" />')
    expect(head).toContain('Midnight &lt;bloom&gt;')
    expect(head).toContain('<meta name="robots" content="noindex" />')

    const small = matchupHead({ origin: 'https://flv.test', preview: { ...preview, isCard: false } })
    expect(small).toContain('<meta name="twitter:card" content="summary" />')
  })

  test('without a database, the page still serves the shell with a generic preview', async () => {
    const response = await handleMatchupPage({
      request: new Request('https://flv.test/api/og-matchup?slug=k3f9mn2p'),
      env: null,
      loadShell: shell,
      limiter: allow,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const html = await response.text()
    expect(html).toContain('<div id="root">')
    expect(html).toContain(`<meta property="og:title" content="${MATCHUP_CALL}" />`)
    expect(html).not.toContain('content="site"')
  })

  test('over the limit, a 429 with the plain preview', async () => {
    const response = await handleMatchupPage({
      request: new Request('https://flv.test/m/k3f9mn2p'),
      env: null,
      loadShell: shell,
      limiter: async () => ({ allowed: false as const, reason: 'limited' as const, retryAfter: 9 }),
    })
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('9')
  })
})
