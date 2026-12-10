import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, latestCode, newEmail, openPanel, publishWithPlaceholders, signIn } from './helpers'

/**
 * Remixing: from a published design's page a signed-in visitor opens a copy
 * of that published version in their own studio as a new draft. A visitor
 * signed out goes through sign-in and lands in the remix. The copy credits
 * the original, draws the original's uploaded image, and once published
 * its page credits the original, which lists it. The designer chooses at
 * publish time; with remixes off there's no Remix and the server refuses.
 */

const emails: string[] = []
let slug = ''
let originalAssetId = ''

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.describe.configure({ mode: 'serial' })

type Layer = { id: string; kind: string; assetId?: string }

async function token({ page }: { page: Page }) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
}

async function frontImages({ page, designId }: { page: Page; designId: string }): Promise<Layer[]> {
  const headers = { Authorization: `Bearer ${await token({ page })}` }
  const response = await page.request.get(`/api/flp/designs/${designId}`, { headers })
  const layers = ((await response.json()) as { head: { content: { panels: { front: { layers: Layer[] } } } } }).head.content.panels.front.layers
  return layers.filter((layer) => layer.kind === 'image')
}

async function pagePng({ page }: { page: Page }) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 96
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ff00ff'
    context.fillRect(0, 0, 96, 96)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  return Buffer.from(base64, 'base64')
}

async function newDesign({ page, title }: { page: Page; title: string }) {
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/)
  const name = page.getByRole('textbox', { name: 'Design name' })
  await name.fill(title)
  await name.press('Enter')
  await expectSaved({ page })
  return new URL(page.url()).searchParams.get('cloud')!
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'remix-designer' })
  emails.push(email)
  const page = await browser.newPage()
  await signIn({ page, email })
  const designId = await newDesign({ page, title: 'Remix source tee' })

  // An uploaded image: private to the designer, so the remix must get its own copy.
  await chooseTool({ page, tool: 'Upload' })
  await page.locator('input[type="file"]').setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: await pagePng({ page }) })
  await expect.poll(async () => (await frontImages({ page, designId })).length, { timeout: 30_000 }).toBe(1)
  originalAssetId = (await frontImages({ page, designId }))[0]!.assetId!

  // The publish review offers the choice for a public design, off until the
  // designer ticks it (owner, 9 Dec). A link-only design (the first choice) can't be remixed.
  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('radio', { name: /^Just people I send it to/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Let others remix this design' })).toHaveCount(0)
  await expect(page.getByTestId('publish-no-reuse')).toHaveText('People see pictures of it, never your design files. Link-only designs can’t be remixed.')
  await page.getByRole('radio', { name: /^Everyone/ }).check()
  await expect(page.getByRole('checkbox', { name: 'Let others remix this design' })).not.toBeChecked()
  await page.getByRole('group', { name: 'Publish review' }).getByRole('button', { name: 'Cancel' }).click()

  slug = await publishWithPlaceholders({ page, allowRemix: true })
  await page.close()
})

test('signed out, Remix goes through sign-in and lands in a credited copy that draws the original’s image', async ({ browser }) => {
  test.setTimeout(150_000)
  const context = await browser.newContext()
  const page = await context.newPage()
  const email = newEmail({ label: 'remix-visitor' })
  emails.push(email)

  await page.goto(`/s/${slug}`)
  await expect(page.getByRole('heading', { name: 'Remix source tee' })).toBeVisible()
  await page.getByRole('link', { name: 'Sign in to remix' }).click()
  await expect(page).toHaveURL(/\/sign-in\?/)

  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByRole('textbox', { name: '6-digit code' }).fill(await latestCode({ email, after: requested }))
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Back on the page, the remix is made and the studio opens on it.
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/, { timeout: 30_000 })
  const accept = page.getByRole('button', { name: 'Accept and continue' })
  const credit = page.getByTestId('remix-credit')
  await accept.or(credit).first().waitFor({ timeout: 30_000 })

  if (await accept.isVisible()) {
    await accept.click()
  }

  await expect(credit).toHaveText('Remix of Remix source tee')
  await expect(credit.getByRole('link', { name: 'Remix source tee' })).toHaveAttribute('href', `/s/${slug}`)
  await expect(page.getByRole('textbox', { name: 'Design name' })).toHaveValue('Remix of Remix source tee')

  // The image is the visitor's own copy, ready to draw.
  const remixId = new URL(page.url()).searchParams.get('cloud')!
  const images = await frontImages({ page, designId: remixId })
  expect(images).toHaveLength(1)
  expect(images[0]!.assetId).not.toBe(originalAssetId)
  const asset = await page.request.get(`/api/flp/assets/${images[0]!.assetId}`, { headers: { Authorization: `Bearer ${await token({ page })}` } })
  expect(asset.status()).toBe(200)
  expect(((await asset.json()) as { status: string }).status).toBe('ready')

  // Published, the remix credits the original, and the original lists it.
  const remixSlug = await publishWithPlaceholders({ page, allowRemix: true })
  await page.goto(`/s/${remixSlug}`)
  const remixOf = page.getByTestId('remix-of')
  await expect(remixOf).toHaveText('Remix of Remix source tee')
  await expect(remixOf.getByRole('link')).toHaveAttribute('href', `/s/${slug}`)

  await page.goto(`/s/${slug}`)
  await expect(page.getByRole('heading', { name: '1 remix' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Remix of Remix source tee' })).toHaveAttribute('href', `/s/${remixSlug}`)

  // Signed in now, Remix is a button.
  await expect(page.getByRole('button', { name: 'Remix', exact: true })).toBeVisible()
  await context.close()
})

test('with remixes off there is no Remix, and the server refuses a copy', async ({ browser }) => {
  test.setTimeout(150_000)
  const page = await browser.newPage()
  const email = newEmail({ label: 'remix-closed' })
  emails.push(email)
  await signIn({ page, email })
  const designId = await newDesign({ page, title: 'Closed tee' })
  const closedSlug = await publishWithPlaceholders({ page, allowRemix: true })
  const headers = { Authorization: `Bearer ${await token({ page })}` }
  const { head } = (await (await page.request.get(`/api/flp/designs/${designId}`, { headers })).json()) as { head: { seq: number } }
  const republished = await page.request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq: head.seq, allowRemix: false } })
  expect(republished.status()).toBe(200)

  await page.goto(`/s/${closedSlug}`)
  await expect(page.getByRole('heading', { name: 'Closed tee' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remix', exact: true })).toHaveCount(0)

  const refused = await page.request.post(`/api/flp/public/${closedSlug}/remix`, {
    headers,
    data: { seq: head.seq, mutationKey: crypto.randomUUID() },
  })
  expect(refused.status()).toBe(403)
  await page.close()
})
