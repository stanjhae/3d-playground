import { describe, expect, test } from 'vitest'

import { replaceSiteHead } from './html-shell'
import { HEAD_ROUTES, bootScriptFile, routeHead, routeHeadFile, routePreloads, withBootScript } from './route-heads'
import { SITEMAP_PATHS, sitemapXml } from './site-origin'

describe('Vote and Ranking heads (benchmark P1-3, P2-2)', () => {
  test('each has its own title, description, canonical, og:url and the site card', () => {
    const vote = routeHead({ origin: 'https://house.test', path: '/vote' })

    expect(vote).toContain('<title>Vote on new 3D fashion designs · Fashion Leader Vote</title>')
    expect(vote).toContain('og:title" content="Vote on new 3D fashion designs"')
    expect(vote).toContain('<link rel="canonical" href="https://house.test/vote" />')
    expect(vote).toContain('og:url" content="https://house.test/vote"')
    expect(vote).toContain('og:image" content="https://house.test/og-default.png"')
    expect(vote).toContain('og:site_name" content="Fashion Leader Vote"')
    expect(vote).toContain('name="description" content="Pick the designs you’d wear.')

    const ranking = routeHead({ origin: 'https://house.test', path: '/ranking' })
    expect(ranking).toContain('<title>Top 3D fashion designs this week · Fashion Leader Vote</title>')
    expect(ranking).toContain('<link rel="canonical" href="https://house.test/ranking" />')
  })

  test('replaces the shell’s site head, once', () => {
    const shell = '<html><head><title>Fashion Leader Vote</title><meta property="og:title" content="Fashion Leader Vote" /></head><body></body></html>'

    for (const path of HEAD_ROUTES) {
      const html = replaceSiteHead({ shell, head: routeHead({ origin: 'https://house.test', path }) })
      expect(html.match(/<title>/g)).toHaveLength(1)
      expect(html.match(/property="og:title"/g)).toHaveLength(1)
      expect(routeHeadFile({ path })).toBe(`${path.slice(1)}.html`)
    }
  })

  test('both are in the sitemap', () => {
    expect(SITEMAP_PATHS).toEqual(expect.arrayContaining(['/vote', '/ranking']))
    expect(sitemapXml({ origin: 'https://house.test' })).toContain('<loc>https://house.test/ranking</loc>')
  })
})

describe('Vote and Ranking preload their code (LCP work, 13 Dec)', () => {
  const manifest = {
    'index.html': { file: 'assets/index-a.js', isEntry: true },
    'src/routes/vote.tsx?tsr-split=component': { file: 'assets/vote-b.js', imports: ['index.html', '_DesignTile-c.js', '_VoteButton-d.js'] },
    '_DesignTile-c.js': { file: 'assets/DesignTile-c.js', imports: ['index.html', '_GownCredit-e.js'] },
    '_VoteButton-d.js': { file: 'assets/VoteButton-d.js', imports: ['index.html', '_DesignTile-c.js'] },
    '_GownCredit-e.js': { file: 'assets/GownCredit-e.js', imports: ['index.html'] },
  }

  test('the route chunk and everything it imports, each once, without the entry', () => {
    expect(routePreloads({ manifest, path: '/vote' })).toBe(
      [
        '<link rel="modulepreload" crossorigin href="/assets/vote-b.js" />',
        '<link rel="modulepreload" crossorigin href="/assets/DesignTile-c.js" />',
        '<link rel="modulepreload" crossorigin href="/assets/GownCredit-e.js" />',
        '<link rel="modulepreload" crossorigin href="/assets/VoteButton-d.js" />',
      ].join('\n'),
    )
  })

  test('null for a route the build has no code for, so the build refuses', () => {
    expect(routePreloads({ manifest, path: '/ranking' })).toBeNull()
  })
})

describe('Vote’s boot script goes ahead of the entry (LCP work, 15 Dec)', () => {
  const shell = [
    '<head>',
    '    <script type="module" crossorigin src="/assets/index-Fki_Pqb-.js"></script>',
    '    <link rel="stylesheet" crossorigin href="/assets/index-a.css">',
    '</head>',
  ].join('\n')

  test('asked for first, async, once', () => {
    const file = bootScriptFile({ hash: '7lMo539y' })
    const html = withBootScript({ html: shell, file })!

    expect(file).toBe('assets/vote-boot-7lMo539y.js')
    expect(html.match(/vote-boot-/g)).toHaveLength(1)
    expect(html.indexOf('<script type="module" async src="/assets/vote-boot-7lMo539y.js"></script>')).toBeLessThan(html.indexOf('/assets/index-Fki_Pqb-.js'))
  })

  test('null without an entry script, so the build refuses', () => {
    expect(withBootScript({ html: '<head></head>', file: bootScriptFile({ hash: 'x' }) })).toBeNull()
  })
})
