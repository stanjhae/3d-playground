import { expect, type Page, test } from '@playwright/test'

import { cloudDesignCount, createTee, deleteAccounts, expectSaved, latestCode, newEmail, passTermsGate, signIn, startDesign } from './helpers'

/**
 * Saving for everyone, Save & exit, and sign-up at the moment of value
 * (client review, 21 Dec). A guest's design says "Saved on this device"
 * after every change and the browser is asked to keep it; a signed-in
 * design says "Saved". Save & exit sits beside Publish at every step. A
 * guest is asked to sign up at Save & exit, at Publish, and after a few
 * changes by a small card that does not come back once closed; never on
 * entering the studio. Signing up carries the draft into the new account.
 * Runs on `chromium`, `chromium-touch` and `ipad`.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** Counts the studio asking the browser to keep its storage. */
async function watchPersist({ page }: { page: Page }) {
  await page.addInitScript(() => {
    const target = window as unknown as { __persistAsked: number }
    target.__persistAsked = 0
    const storage = navigator.storage

    if (storage?.persist) {
      const persist = storage.persist.bind(storage)
      storage.persist = () => {
        target.__persistAsked += 1
        return persist()
      }
    }
  })
}

/** A real change: a graphic from the library onto the side in view. */
async function addGraphic({ page, index = 0 }: { page: Page; index?: number }) {
  const tile = page.locator('[data-studio-part="tools"] button[draggable="true"]').nth(index)
  await tile.scrollIntoViewIfNeeded()
  await tile.click()
}

async function openGraphics({ page }: { page: Page }) {
  const graphics = page.getByRole('navigation', { name: 'Studio' }).getByRole('radio', { name: 'Graphics', exact: true })
  await graphics.click()
  await expect(graphics).toHaveAttribute('aria-checked', 'true')
}

/** Finishes the email sign-in on the sign-in page the studio sent us to. */
async function signInHere({ page, email }: { page: Page; email: string }) {
  await expect(page).toHaveURL(/\/sign-in\?/)
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email, after: requested })
  await page.getByRole('textbox', { name: '6-digit code' }).fill(code)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('a guest is never asked on entering; after a few changes a card offers sign-up, and once closed it stays closed', async ({ page }) => {
  test.setTimeout(120_000)
  await watchPersist({ page })
  await startDesign({ page, garment: 'tee' })
  const header = page.locator('[data-studio-part="header"]')

  // Nothing asks on arrival, and there is nothing to say saved yet.
  await expect(page.getByTestId('sign-up-dialog')).not.toBeVisible()
  await expect(page.getByTestId('keep-design-prompt')).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'Save & exit' })).toBeVisible()

  await openGraphics({ page })
  await addGraphic({ page, index: 0 })
  // Saved on this device after the change, in words a phone shows too.
  const status = header.getByTestId('guest-save-status')
  await expect(status).toContainText('Saved')
  await expect(status).toContainText('on this device')
  expect((await status.boundingBox())!.width).toBeGreaterThan(30)
  await expect(page.getByTestId('keep-design-prompt')).toHaveCount(0)
  // The browser was asked to keep the draft.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __persistAsked: number }).__persistAsked)).toBeGreaterThanOrEqual(1)

  await addGraphic({ page, index: 1 })
  await addGraphic({ page, index: 2 })
  const prompt = page.getByTestId('keep-design-prompt')
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('Keep this design: sign up')
  // Not a dialog: nothing behind it is blocked, and focus stayed where it was.
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await prompt.evaluate((node) => node.contains(document.activeElement))).toBe(false)

  await prompt.getByRole('button', { name: 'Not now' }).click()
  await expect(prompt).toHaveCount(0)
  await addGraphic({ page, index: 3 })
  await addGraphic({ page, index: 4 })
  await addGraphic({ page, index: 5 })
  await page.waitForTimeout(500)
  await expect(page.getByTestId('keep-design-prompt')).toHaveCount(0)
  // Nor after a reload in the same visit.
  await page.reload()
  await expect(header.getByTestId('guest-save-status')).toContainText('on this device', { timeout: 30_000 })
  await openGraphics({ page })
  for (const index of [6, 7, 8]) {
    await addGraphic({ page, index })
  }
  await page.waitForTimeout(500)
  await expect(page.getByTestId('keep-design-prompt')).toHaveCount(0)
})

test('Save & exit on a fresh draft with no change just leaves', async ({ page }) => {
  await startDesign({ page, garment: 'tee' })
  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Save & exit' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByTestId('sign-up-dialog')).not.toBeVisible()
})

test('a guest at Save & exit signs up, and the design is in My Studio of the new account', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'save-exit-guest' })
  emails.push(email)
  await startDesign({ page, garment: 'tee' })
  await openGraphics({ page })
  await addGraphic({ page })
  await expect(page.getByTestId('guest-save-status')).toContainText('on this device')

  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Save & exit' }).click()
  const dialog = page.getByRole('dialog', { name: 'Save your design to an account' })
  await expect(dialog).toBeVisible()
  // A real modal: focus is in it, and Escape closes it.
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()

  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Save & exit' }).click()
  await dialog.getByRole('button', { name: 'Sign up with email' }).click()
  await signInHere({ page, email })
  await expect(page).toHaveURL(/\/studio/, { timeout: 60_000 })
  await passTermsGate({ page })
  await expect.poll(() => cloudDesignCount({ page }), { timeout: 30_000 }).toBe(1)
})

test('a guest at Publish is asked to sign up in the same dialog', async ({ page }) => {
  await startDesign({ page, garment: 'tee' })
  await openGraphics({ page })
  await addGraphic({ page })
  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByTestId('guest-publish').getByRole('button', { name: 'Sign up to publish' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign up to publish' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Not now' }).click()
  await expect(dialog).not.toBeVisible()
})

test('signed in, the header says Saved after a change, and Save & exit saves then opens My Studio', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'save-exit' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  const header = page.locator('[data-studio-part="header"]')
  // Shown in words on a phone as on a laptop, not only said to a reader.
  const shown = header.locator('[data-save-button]')
  await expect(shown).toContainText('Saved')
  expect((await shown.boundingBox())!.width).toBeGreaterThan(44)

  await openGraphics({ page })
  await addGraphic({ page })
  await expect(page.getByRole('status').filter({ hasText: 'Saving…' }).or(shown.filter({ hasText: 'Saved' })).first()).toBeVisible()
  await header.getByRole('button', { name: 'Save & exit' }).click()
  await expect(page).toHaveURL(/\/studio/, { timeout: 30_000 })
  // What was added is in the account.
  const layers = await page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const list = await (await fetch('/api/flp/designs', { headers: { Authorization: `Bearer ${token}` } })).json()
    const designs = (Array.isArray(list) ? list : (list.designs ?? list.items)) as { id: string }[]
    const { head } = await (await fetch(`/api/flp/designs/${designs[0]!.id}`, { headers: { Authorization: `Bearer ${token}` } })).json()
    return (head.content.panels.front.layers as unknown[]).length + (head.content.panels.back?.layers as unknown[] | undefined ?? []).length
  })
  expect(layers).toBeGreaterThanOrEqual(1)
})
