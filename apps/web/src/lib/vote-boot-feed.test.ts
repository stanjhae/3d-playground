import { describe, expect, test } from 'vitest'

import { AUTH_STORAGE_KEY } from './auth/storage-key'
import { BOOT_FEED_KEY, BOOT_FEED_PATH, firstPicture, startBootFeed, takeBootFeed } from './vote-boot-feed'

type Link = { rel: string; as: string; href: string; fetchPriority: string }

function fakeWindow({ path = '/vote', search = '', stored = null as string | null, body = { designs: [{ image: '/api/flp/public/a-tee/image?seq=3' }], next: null } as unknown, status = 200 } = {}) {
  const asked: string[] = []
  const links: Link[] = []
  const win = {
    location: { pathname: path, search },
    localStorage: { getItem: (key: string) => (key === AUTH_STORAGE_KEY ? stored : null) },
    fetch: (input: string) => {
      asked.push(input)
      return Promise.resolve(new Response(JSON.stringify(body), { status }))
    },
    document: {
      createElement: () => ({ rel: '', as: '', href: '', fetchPriority: '' }) as unknown as HTMLElement,
      head: { append: (link: Link) => links.push(link) } as unknown as HTMLHeadElement,
    },
  }
  return { win, asked, links }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('Vote boot script (LCP work, 15 Dec)', () => {
  test('a visitor: starts the anonymous feed and preloads its first picture, high priority', async () => {
    const { win, asked, links } = fakeWindow()
    const boot = startBootFeed({ win, now: 5 })

    expect(asked).toEqual([BOOT_FEED_PATH])
    expect(boot?.at).toBe(5)
    await settle()
    expect(links).toEqual([{ rel: 'preload', as: 'image', href: '/api/flp/public/a-tee/image?seq=3', fetchPriority: 'high' }])

    // The app takes the same response, once.
    expect(takeBootFeed({ win })).toBe(boot)
    expect(takeBootFeed({ win })).toBeNull()
    expect(BOOT_FEED_KEY in win).toBe(false)
  })

  test('the app can still read the body the boot script looked into', async () => {
    const { win } = fakeWindow()
    startBootFeed({ win })
    await settle()
    const response = await takeBootFeed({ win })!.response
    expect(await response.json()).toEqual({ designs: [{ image: '/api/flp/public/a-tee/image?seq=3' }], next: null })
  })

  test('stays out with a session stored, in compare mode and off /vote', () => {
    for (const options of [{ stored: '{"access_token":"…"}' }, { search: '?mode=compare' }, { path: '/ranking' }]) {
      const { win, asked } = fakeWindow(options)
      expect(startBootFeed({ win })).toBeNull()
      expect(asked).toEqual([])
      expect(takeBootFeed({ win })).toBeNull()
    }
  })

  test('no preload for a failed or empty feed', async () => {
    for (const options of [{ status: 503 }, { body: { designs: [], next: null } }]) {
      const { win, links } = fakeWindow(options)
      startBootFeed({ win })
      await settle()
      expect(links).toEqual([])
    }
  })

  test('only our own picture addresses', () => {
    expect(firstPicture({ page: { designs: [{ image: 'https://elsewhere.test/x.jpg' }] } })).toBeNull()
    expect(firstPicture({ page: { designs: [{ image: '/api/flp/public/a/image?seq=1' }] } })).toBe('/api/flp/public/a/image?seq=1')
    expect(firstPicture({ page: null })).toBeNull()
  })
})
