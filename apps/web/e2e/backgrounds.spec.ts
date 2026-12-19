import { type Locator, type Page, expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, openPanel, publishWithPlaceholders, signIn } from './helpers'

/**
 * One Background choice (client clip 14, 11 Dec): Black, White, Grey,
 * Forest and Beach. A choice changes the stage at once, is saved with the
 * design, comes back after a reload, shows on a phone, and the share page
 * shows the same one.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The colour near the top-left corner of what `target` shows on screen, as [r, g, b]. */
async function cornerColour({ page, target }: { page: Page; target: Locator }) {
  const png = (await target.screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0)
    const [r, g, b] = context.getImageData(Math.round(image.width * 0.04), Math.round(image.height * 0.04), 1, 1).data
    return [r!, g!, b!] as const
  }, png)
}

/** Sky blue: clearly more blue than red, unlike the studio's grey. */
function isSkyBlue([r, , b]: readonly [number, number, number]) {
  return b - r > 40
}

test('a background changes the stage at once, is saved, survives a reload, shows on a phone and on the share page', async ({ page, browser }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'backgrounds' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  const title = page.getByRole('textbox', { name: 'Design name' })
  await title.fill('Beach tee')
  await title.press('Enter')
  await expectSaved({ page })

  await openPanel({ page, name: 'Publish' })
  const stage = page.locator('[data-background]').first()
  await expect(stage).toHaveAttribute('data-background', 'white')
  const studioCanvas = stage.locator('canvas')
  await expect.poll(async () => isSkyBlue(await cornerColour({ page, target: studioCanvas }))).toBe(false)

  const choice = page.getByRole('radiogroup', { name: 'Background' })
  await expect(choice.getByRole('radio')).toHaveText(['Black', 'White', 'Grey', 'Forest', 'Beach'])
  await choice.getByRole('radio', { name: 'Beach' }).click()
  await expect(choice.getByRole('radio', { name: 'Beach' })).toHaveAttribute('aria-checked', 'true')
  await expect(stage).toHaveAttribute('data-background', 'beach')
  // At once: the stage itself turns to the beach's sky.
  await expect.poll(async () => isSkyBlue(await cornerColour({ page, target: studioCanvas })), { timeout: 15_000 }).toBe(true)

  // Saved with the design.
  await expect
    .poll(async () => {
      const designId = new URL(page.url()).searchParams.get('cloud')!
      return page.evaluate(async (id) => {
        const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
        const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
        return (await response.json()).head.content.background ?? null
      }, designId)
    }, { timeout: 30_000 })
    .toEqual({ id: 'beach' })

  // After a reload, still the beach.
  await page.reload()
  await openPanel({ page, name: 'Publish' })
  await expect(page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Beach' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('[data-background]').first()).toHaveAttribute('data-background', 'beach')

  // On a phone the choice is there too, and changes the stage.
  await page.setViewportSize({ width: 392, height: 850 })
  const phoneChoice = page.getByRole('radiogroup', { name: 'Background' })
  await expect(phoneChoice).toBeVisible()
  await phoneChoice.getByRole('radio', { name: 'Forest' }).click()
  await expect(page.locator('[data-background]').first()).toHaveAttribute('data-background', 'forest')
  await phoneChoice.getByRole('radio', { name: 'Beach' }).click()
  await expect(page.locator('[data-background]').first()).toHaveAttribute('data-background', 'beach')
  await page.setViewportSize({ width: 1280, height: 800 })
  await expectSaved({ page })

  // The share page shows the same background.
  const slug = await publishWithPlaceholders({ page })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await context.addInitScript(() => {
    // CI runners report few cores; a capable device loads the 3D view by itself (as share-3d.spec does).
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
  })
  const visitor = await context.newPage()
  await visitor.goto(`/s/${slug}`)
  await expect(visitor.getByTestId('share-stage')).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
  const shareStage = visitor.locator('[data-background]').first()
  await expect(shareStage).toHaveAttribute('data-background', 'beach')
  await expect.poll(async () => isSkyBlue(await cornerColour({ page: visitor, target: visitor.getByTestId('share-3d-canvas') })), { timeout: 15_000 }).toBe(true)
  await context.close()
})
