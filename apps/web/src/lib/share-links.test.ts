import { describe, expect, test } from 'vitest'

import { canShareNatively, designShareText, shareCardUrl, shareNatively, shareTargets } from './share-links'

const URL_ = 'https://beta.fashionleadervote.com/s/midnight-bloom-k3f9'
const CARD = 'https://beta.fashionleadervote.com/s/midnight-bloom-k3f9/card.jpg'

function query(href: string) {
  return Object.fromEntries(new URL(href).searchParams)
}

describe('share links', () => {
  test('X, WhatsApp, Pinterest and Facebook, in that order', () => {
    expect(shareTargets({ url: URL_, title: 'Midnight Bloom', image: CARD }).map((target) => target.label)).toEqual([
      'X',
      'WhatsApp',
      'Pinterest',
      'Facebook',
    ])
  })

  test('each link carries the page and its title, encoded', () => {
    const [x, whatsapp, pinterest, facebook] = shareTargets({ url: URL_, title: 'Bloom & co #1', image: CARD })

    expect(x!.href.startsWith('https://x.com/intent/tweet?')).toBe(true)
    expect(query(x!.href)).toEqual({ text: 'Bloom & co #1', url: URL_ })
    expect(query(whatsapp!.href)).toEqual({ text: `Bloom & co #1 ${URL_}` })
    expect(new URL(pinterest!.href).origin).toBe('https://www.pinterest.com')
    expect(query(pinterest!.href)).toEqual({ url: URL_, media: CARD, description: 'Bloom & co #1' })
    expect(query(facebook!.href)).toEqual({ u: URL_ })
  })

  test('without a picture there is no Pinterest link', () => {
    expect(shareTargets({ url: URL_, title: 'A', image: null }).map((target) => target.id)).toEqual(['x', 'whatsapp', 'facebook'])
  })

  test('the share card URL', () => {
    expect(shareCardUrl({ origin: 'https://beta.fashionleadervote.com', slug: 'midnight-bloom-k3f9' })).toBe(CARD)
  })

  test('a shared design asks for the vote first; a link-only one is only named', () => {
    expect(designShareText({ title: 'Midnight Bold' })).toBe('Vote for “Midnight Bold” on Fashion Leader Vote')
    expect(designShareText({ title: 'Midnight Bold', linkOnly: true })).toBe('“Midnight Bold” on Fashion Leader Vote')
    const [x, whatsapp] = shareTargets({ url: URL_, title: designShareText({ title: 'Midnight Bold' }) })
    expect(query(x!.href).text).toBe('Vote for “Midnight Bold” on Fashion Leader Vote')
    expect(query(whatsapp!.href).text).toBe(`Vote for “Midnight Bold” on Fashion Leader Vote ${URL_}`)
  })
})

describe('the system share sheet', () => {
  test('is offered only where the browser has one', () => {
    expect(canShareNatively(undefined)).toBe(false)
    expect(canShareNatively({})).toBe(false)
    expect(canShareNatively({ share: async () => {} })).toBe(true)
    expect(canShareNatively({ share: async () => {}, canShare: () => false })).toBe(false)
  })

  test('closing it is a cancel; a refusal is a failure', async () => {
    const abort = Object.assign(new Error('closed'), { name: 'AbortError' })
    const shared: ShareData[] = []

    await expect(
      shareNatively({ url: URL_, title: 'Bloom', nav: { share: async (data?: ShareData) => void shared.push(data!) } }),
    ).resolves.toBe('shared')
    expect(shared).toEqual([{ title: 'Bloom', url: URL_ }])
    await expect(shareNatively({ url: URL_, title: 'Bloom', nav: { share: () => Promise.reject(abort) } })).resolves.toBe('cancelled')
    await expect(shareNatively({ url: URL_, title: 'Bloom', nav: { share: () => Promise.reject(new Error('no')) } })).resolves.toBe('failed')
  })
})
