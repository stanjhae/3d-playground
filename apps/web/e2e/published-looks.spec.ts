import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, publishWithPlaceholders, signIn, createTee } from './helpers'

/**
 * Published looks: a design tried on a figure and offered in colourways is
 * published with pictures of both, and its share page leads with the figure
 * and follows the swatch picked with its pictures, not only its 3D view.
 * The pictures are placeholders sent through the API, as a real render takes
 * minutes on a runner; `render-proof.spec.ts` photographs the real ones.
 */

const emails: string[] = []
let slug = ''

test.describe.configure({ mode: 'serial' })

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function goToStep({ page, step }: { page: Page; step: string }) {
  const url = new URL(page.url())
  url.searchParams.set('step', step)
  await page.goto(url.toString())
  await expectSaved({ page })
}

/** A one-colour JPEG, so each published picture can be told apart by its bytes. */
async function placeholder({ page, color }: { page: Page; color: string }) {
  return page.evaluate((fill) => {
    const canvas = document.createElement('canvas')
    canvas.width = 48
    canvas.height = 60
    const context = canvas.getContext('2d')!
    context.fillStyle = fill
    context.fillRect(0, 0, 48, 60)
    const url = canvas.toDataURL('image/jpeg', 0.9)
    return url.slice(url.indexOf(',') + 1)
  }, color)
}

test('a design tried on its figure, in two colourways, publishes with their pictures', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'looks-owner' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  // Colour versions for voters are set on the Publish step (client review, 21 Dec).
  await goToStep({ page, step: 'share' })
  const colourways = page.getByTestId('colourways')
  await colourways.getByRole('button', { name: 'Add colourway' }).click()
  const name = colourways.getByRole('textbox', { name: 'Colourway name' })
  await name.fill('Midnight')
  await name.press('Enter')
  await expectSaved({ page })

  // The figure is saved with the design (render-proof.spec.ts checks it's worn).
  await goToStep({ page, step: 'share' })
  const figure = page.getByRole('button', { name: 'Tall · Male', exact: true })

  if ((await figure.getAttribute('aria-pressed')) !== 'true') {
    await figure.click()
  }

  await expect(figure).toHaveAttribute('aria-pressed', 'true')
  await expectSaved({ page })

  // The review says what else the page will show.
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('group', { name: 'Publish review' })).toContainText(
    'It also shows your design on its figure and each of its 2 colourways.',
  )
  await page.getByRole('button', { name: 'Cancel' }).click()

  slug = await publishWithPlaceholders({
    page,
    extras: [
      { kind: 'look_front', data: await placeholder({ page, color: '#c08060' }) },
      { kind: 'look_back' },
      { kind: 'colourway_2', data: await placeholder({ page, color: '#1f2a44' }) },
      { kind: 'colourway_2_back', data: await placeholder({ page, color: '#44221f' }) },
    ],
  })

  // Only the colourways the design has: a third is refused.
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const { head } = (await (await page.request.get(`/api/flp/designs/${designId}`, { headers: { Authorization: `Bearer ${token}` } })).json()) as {
    head: { seq: number }
  }
  const data = await placeholder({ page, color: '#000000' })
  const views = ['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right'].map((kind) => ({ kind, data }))
  const refused = await page.request.post(`/api/flp/designs/${designId}/renders`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { seq: head.seq, renders: [...views, { kind: 'colourway_3', data }] },
  })
  expect(refused.status()).toBe(422)
  expect(await refused.text()).toContain('this version has no such colourway')
})

test('the share page leads with the garment, and the figure’s pictures follow the colourway picked', async ({ page }) => {
  test.setTimeout(90_000)
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }
  expect(Object.keys(payload.renders)).toEqual([
    'view_front',
    'view_three_quarter',
    'view_back',
    'view_left',
    'view_right',
    'look_front',
    'look_back',
    'colourway_2',
    'colourway_2_back',
  ])

  // The first paint (server-drawn) preloads the garment's front view, not the figure (beta audit, 10 Dec).
  const html = await (await page.request.get(`/s/${slug}`)).text()
  expect(html).toContain(`rel="preload" as="image" href="${payload.renders.view_front!.replace('&', '&amp;')}"`)

  await page.goto(`/s/${slug}`)
  const poster = page.getByTestId('share-stage').locator('img').first()
  await expect(poster).toHaveAttribute('src', payload.renders.view_front!)

  const looks = page.getByTestId('share-looks')
  await expect(looks.getByText('On the figure', { exact: true })).toBeVisible()
  await expect(looks.getByText('On the figure, back', { exact: true })).toBeVisible()
  const leadTile = looks.locator('img').first()
  const backTile = looks.locator('img').nth(1)
  await expect(leadTile).toHaveAttribute('src', payload.renders.look_front!)
  await expect(backTile).toHaveAttribute('src', payload.renders.look_back!)

  const swatches = page.getByTestId('share-colourways').getByRole('radiogroup', { name: 'Colourway shown' })
  await swatches.getByRole('radio', { name: /Midnight/ }).click()
  await expect(leadTile).toHaveAttribute('src', payload.renders.colourway_2!)
  // The colourway's pictures are on the figure: the hero stays the garment as drawn.
  await expect(poster).toHaveAttribute('src', payload.renders.view_front!)
  await expect(looks.getByText('On the figure · Midnight', { exact: true })).toBeVisible()
  // The back tile follows too, not only the lead.
  await expect(backTile).toHaveAttribute('src', payload.renders.colourway_2_back!)
  await expect(looks.getByText('On the figure, back · Midnight', { exact: true })).toBeVisible()
  // The garment views stay as drawn; there is a picture, so no "pictures show the first" note.
  await expect(page.getByRole('img', { name: /, front view$/ })).toHaveAttribute('src', payload.renders.view_front!)
  await expect(page.getByText(/The pictures show the first/)).toHaveCount(0)

  await swatches.getByRole('radio', { name: /Original/ }).click()
  await expect(leadTile).toHaveAttribute('src', payload.renders.look_front!)
  await expect(backTile).toHaveAttribute('src', payload.renders.look_back!)
})

test('on a phone the picture comes before the share buttons in reading and tab order', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  await page.goto(`/s/${slug}`)
  const picture = page.getByTestId('share-picture')
  const share = page.getByTestId('share-buttons')
  await expect(share).toBeVisible()

  // Source order is what screen readers read: title and vote, the picture, then sharing.
  const order = await page.evaluate(() => {
    const at = (selector: string) => document.querySelector(selector)!
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const heading = at('h1')
    const stage = at('[data-testid="share-stage"]')
    const buttons = at('[data-testid="share-buttons"]')
    return { headingFirst: follows(heading, stage), pictureFirst: follows(stage, buttons) }
  })
  expect(order).toEqual({ headingFirst: true, pictureFirst: true })

  // And it is what is shown: the picture sits above the buttons.
  expect((await picture.boundingBox())!.y).toBeLessThan((await share.boundingBox())!.y)

  // Tab from the vote: the picture's controls (the swatches at least) come before Share.
  await page.getByRole('link', { name: 'Sign in to vote' }).focus()
  const stops: string[] = []

  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press('Tab')
    const where = await page.evaluate(() =>
      document.activeElement?.closest('[data-testid="share-picture"]')
        ? 'picture'
        : document.activeElement?.closest('[data-testid="share-buttons"]')
          ? 'share'
          : 'other',
    )
    stops.push(where)

    if (where === 'share') {
      break
    }
  }

  expect(stops).toContain('picture')
  expect(stops.indexOf('picture')).toBeLessThan(stops.indexOf('share'))
  await page.close()
})
