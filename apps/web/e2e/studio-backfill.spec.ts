import { randomUUID } from 'node:crypto'

import { type APIRequestContext, type Page, expect, test } from '@playwright/test'

import { type CanonicalDocument, createEmptyCanonicalDocument } from '../src/lib/canonical-document'
import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { templateForGarment } from '../src/lib/template-manifest'
import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * My Studio shows every design in 3D (collaborator point 13, beta audit
 * 6 Dec): designs saved before card stills, and never opened since, are
 * drawn in 3D while My Studio is idle, one at a time, and swapped in.
 * Seeded as beta's are: straight through the API, never opened in the
 * studio, so none has a stored still. `BACKFILL_EVIDENCE=<dir>` saves the
 * before and after pages there.
 */

const emails: string[] = []
const EVIDENCE = process.env.BACKFILL_EVIDENCE

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const isThumbnail = (url: string) => /\/api\/flp\/designs\/[^/]+\/thumbnail$/.test(new URL(url).pathname)

function tee({ word, stripes }: { word?: string; stripes?: boolean }) {
  const document = createEmptyCanonicalDocument()
  document.base = { kind: 'solid', color: '#f4f1ea' }
  document.panels.front!.layers = [
    ...(stripes
      ? [
          {
            id: 'paint-stripes',
            kind: 'paint' as const,
            visible: true,
            opacity: 1,
            strokes: [0.3, 0.42, 0.54].map((y, index) => ({
              id: `stripe-${index}`,
              tool: 'brush' as const,
              color: '#c8102e' as const,
              width: 0.05,
              opacity: 1,
              points: [0.05, y, 0.95, y],
            })),
          },
        ]
      : []),
    ...(word
      ? [
          {
            id: 'word-front',
            kind: 'text' as const,
            visible: true,
            opacity: 1,
            x: 0.5,
            y: 0.45,
            scale: 0.2,
            rotation: 0,
            content: word,
            face: 'display' as const,
            color: '#111111' as const,
          },
        ]
      : []),
  ]
  return document
}

function garment({ garmentId, color }: { garmentId: string; color: `#${string}` }) {
  const document = createEmptyCanonicalDocument({ templateId: templateForGarment({ garmentId })!.id })
  document.base = { kind: 'solid', color }
  return document
}

async function seed({ page, request }: { page: Page; request: APIRequestContext }) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const headers = { Authorization: `Bearer ${token}` }
  const create = async ({ title, content }: { title: string; content: CanonicalDocument }) => {
    const response = await request.post('/api/flp/designs', { headers, data: { mutationKey: randomUUID(), title, content } })
    expect(response.status(), title).toBe(201)
    return (await response.json()) as { designId: string; seq: number }
  }

  // Published, then edited: the card can't use the public picture (as beta's Midnight Bold).
  const bold = await create({ title: 'Midnight Bold', content: tee({ word: 'BOLD' }) })
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data }))
  expect((await request.post(`/api/flp/designs/${bold.designId}/renders`, { headers, data: { seq: bold.seq, renders } })).status()).toBe(201)
  expect((await request.post(`/api/flp/designs/${bold.designId}/publication`, { headers, data: { seq: bold.seq } })).status()).toBe(200)
  const edited = tee({ word: 'BOLD' })
  edited.base = { kind: 'solid', color: '#ffffff' }
  const saved = await request.post(`/api/flp/designs/${bold.designId}/versions`, {
    headers,
    data: { baseSeq: bold.seq, mutationKey: randomUUID(), kind: 'autosave', content: edited },
  })
  expect(saved.status()).toBe(201)

  await create({ title: 'Leader Stripe Tee', content: tee({ stripes: true }) })
  await create({ title: 'Evening Gown', content: garment({ garmentId: 'gown', color: '#1d2a5c' }) })
  await create({ title: 'Summer Dress', content: garment({ garmentId: 'dress', color: '#d98a6c' }) })
}

const TITLES = ['Midnight Bold', 'Leader Stripe Tee', 'Evening Gown', 'Summer Dress']
const card = ({ page, title }: { page: Page; title: string }) =>
  page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) })

async function evidence({ page, name }: { page: Page; name: string }) {
  if (!EVIDENCE) {
    return
  }

  for (const [label, size] of [
    ['d', { width: 1366, height: 768 }],
    ['m', { width: 375, height: 812 }],
  ] as const) {
    await page.setViewportSize(size)
    await page.getByRole('heading', { name: 'Your designs' }).scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, document.querySelector('ul[data-layout]')!.getBoundingClientRect().top + window.scrollY - 140))
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${EVIDENCE}/${label}-studio-${name}.png` })
  }

  await page.setViewportSize({ width: 1366, height: 768 })
}

test('designs never opened since stills began get a 3D card still while My Studio is idle', async ({ page, request }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1366, height: 768 })
  const email = newEmail({ label: 'backfill' })
  emails.push(email)
  await signIn({ page, email })
  await seed({ page, request })

  // Before: as the last build showed them, every card flat (the stills can't be stored).
  await page.route('**/api/flp/designs/*/thumbnail', (route) =>
    route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue(),
  )
  await page.reload()

  for (const title of TITLES) {
    const thumbnail = card({ page, title }).locator('[data-thumbnail]')
    // Cards load their picture as they near the screen.
    await thumbnail.scrollIntoViewIfNeeded()
    await expect(thumbnail).toHaveAttribute('data-thumbnail', 'still', { timeout: 30_000 })
  }

  await evidence({ page, name: 'before' })
  await page.unroute('**/api/flp/designs/*/thumbnail')

  // After: drawn one at a time while the page is idle, and swapped in without a reload.
  let drawing = 0
  let most = 0
  const stored: string[] = []
  page.on('request', (sent) => {
    if (isThumbnail(sent.url()) && sent.method() === 'POST') {
      drawing += 1
      most = Math.max(most, drawing)
    }
  })
  page.on('requestfinished', (done) => {
    if (isThumbnail(done.url()) && done.method() === 'POST') {
      drawing -= 1
      stored.push(done.url())
    }
  })
  await page.reload()

  for (const title of TITLES) {
    const thumbnail = card({ page, title }).locator('[data-thumbnail]')
    await thumbnail.scrollIntoViewIfNeeded()
    await expect(thumbnail).toHaveAttribute('data-thumbnail', 'draft', { timeout: 90_000 })
    const image = thumbnail.locator('img').last()
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(240)
    expect(await image.getAttribute('src')).toMatch(/\/thumbs\/v\d+\.(webp|png)\?token=/)
  }

  expect(stored).toHaveLength(TITLES.length)
  expect(most).toBe(1)
  // The offscreen stage is gone once nothing is due: no WebGL context left behind.
  await expect(page.getByTestId('thumbnail-backfill').locator('canvas')).toHaveCount(0)
  await evidence({ page, name: 'after' })

  // Stored for good: the next visit draws nothing and shows the 3D stills straight away.
  stored.length = 0
  await page.reload()
  const gown = card({ page, title: 'Evening Gown' }).locator('[data-thumbnail]')
  await gown.scrollIntoViewIfNeeded()
  await expect(gown).toHaveAttribute('data-thumbnail', 'draft', { timeout: 30_000 })
  await page.waitForTimeout(3_000)
  expect(stored).toHaveLength(0)
})
