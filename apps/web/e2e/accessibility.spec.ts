import { expect, test } from '@playwright/test'

import { expectWcag as expectAccessible, tabTo, walkFocus } from './a11y'
import { createTee } from './garment-step'
import { confirmBlankPublish, deleteAccounts, expectSaved, latestCode, newEmail, passTermsGate, signIn } from './helpers'

/**
 * Automated accessibility scan of the alpha's pages (Q06 #191). Fails on
 * any WCAG 2.2 A/AA violation (`e2e/a11y.ts`); `a11y-wcag22.spec.ts` covers
 * the rest of the product's pages and studio states.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('the landing meets WCAG 2.2 AA on a desktop, a phone or without WebGL, and its focus shows', async ({ page }) => {
  for (const [width, height] of [
    [1280, 800],
    [390, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.locator('#faq details').evaluateAll((items) => items.forEach((item) => item.setAttribute('open', '')))
    await expectAccessible({ page, name: `landing ${width}px` })
  }

  await page.goto('/?webgl=none')
  await expectAccessible({ page, name: 'landing without WebGL' })

  const problems: string[] = []
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await walkFocus({ page, name: 'landing', problems })
  expect(problems).toEqual([])
})

test('sign-in, My Studio, studio, shared page and privacy meet WCAG 2.2 AA', async ({ page, browser }) => {
  // Publishing renders three views in software WebGL on CI runners.
  test.setTimeout(240_000)
  await page.goto('/sign-in')
  await expectAccessible({ page, name: 'sign-in' })

  await page.goto('/privacy')
  await expectAccessible({ page, name: 'privacy' })

  const email = newEmail({ label: 'a11y' })
  emails.push(email)
  await signIn({ page, email })
  await expectAccessible({ page, name: 'studio list' })

  await createTee({ page })
  await expectSaved({ page })
  await expectAccessible({ page, name: 'editor' })

  const designId = new URL(page.url()).searchParams.get('cloud')
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await confirmBlankPublish({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })

  const visitor = await browser.newContext()
  const anonymous = await visitor.newPage()
  await anonymous.goto(new URL((await link.getAttribute('href'))!).pathname)
  await expect(anonymous.getByRole('img')).toHaveCount(5)
  await expectAccessible({ page: anonymous, name: 'shared design' })
  await visitor.close()
})

test('the code step, history, publish review and published state meet WCAG 2.2 AA', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'a11y-steps' })
  emails.push(email)

  await page.goto('/sign-in')
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email, after: requested })
  await expectAccessible({ page, name: 'code step' })
  await page.getByRole('textbox', { name: '6-digit code' }).fill(code === '000000' ? '000001' : '000000')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('status')).toContainText('wrong, already used or expired')
  await expectAccessible({ page, name: 'code step, refused' })
  await page.getByRole('textbox', { name: '6-digit code' }).fill(code)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/studio$/)
  await passTermsGate({ page })

  await createTee({ page })
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Show' }).click()
  await page.getByRole('button', { name: 'Save checkpoint' }).click()
  await expectAccessible({ page, name: 'history, naming a checkpoint' })
  await page.getByRole('complementary', { name: 'Version history' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expectAccessible({ page, name: 'history, name refused' })
  await page.getByLabel('Checkpoint name').fill('First')
  await page.getByRole('complementary', { name: 'Version history' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/Saved checkpoint/)).toBeVisible()
  await page.getByRole('button', { name: 'Restore' }).first().click()
  await expectAccessible({ page, name: 'history, confirming a restore' })

  const designId = new URL(page.url()).searchParams.get('cloud')
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('group', { name: 'Publish review' })).toBeVisible()
  await expectAccessible({ page, name: 'publish review' })
  await confirmBlankPublish({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  await expect(page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })).toBeVisible({ timeout: 120_000 })
  await expectAccessible({ page, name: 'published' })
})

test('save, history, publishing and sharing work from the keyboard alone', async ({ page, browser }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'keyboard' })
  emails.push(email)
  await signIn({ page, email })
  await tabTo({ page, target: page.getByRole('link', { name: 'Create a design' }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.locator('[data-garment-tile="tee"]') })
  await page.keyboard.press('Enter')
  // A draft: the first change below makes it a design in the account.
  await expect(page).toHaveURL(/\/create\?.*garment=tee/)
  await expect(page.locator('[data-studio-part="tools"]')).toBeVisible({ timeout: 30_000 })

  // An edit, saved with no pointer involved.
  // A radio group is one Tab stop; the arrow keys choose within it.
  await tabTo({ page, target: page.getByRole('radio', { name: 'Draw', exact: true }) })
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Text', exact: true })).toBeFocused()
  await expect(page.getByRole('radio', { name: 'Text', exact: true })).toHaveAttribute('aria-checked', 'true')
  await tabTo({ page, target: page.getByPlaceholder('Your text') })
  await page.keyboard.type('KEYS')
  await page.keyboard.press('Enter')
  await expectSaved({ page })

  await tabTo({ page, target: page.getByRole('button', { name: 'Show' }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.getByRole('button', { name: 'Save checkpoint' }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.getByLabel('Checkpoint name') })
  await page.keyboard.type('By keyboard')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Saved checkpoint “By keyboard”/)).toBeVisible()

  await tabTo({ page, target: page.getByRole('button', { name: 'Restore' }).last() })
  await page.keyboard.press('Space')
  const confirm = page.getByRole('button', { name: 'Restore', exact: true }).last()
  await tabTo({ page, target: confirm })
  await page.keyboard.press('Enter')
  await expect(page.getByText(/From v1/).first()).toBeVisible()
  await expectSaved({ page })

  await tabTo({ page, target: page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.getByRole('button', { name: 'Publish…' }) })
  await page.keyboard.press('Enter')
  // Restoring v1 left the tee blank, so publishing asks for a deliberate tick first.
  const blank = page.getByRole('checkbox', { name: 'Publish it with nothing on it' })
  await tabTo({ page, target: blank })
  await page.keyboard.press('Space')
  await expect(blank).toBeChecked()
  await tabTo({ page, target: page.getByRole('button', { name: 'Confirm publish' }) })
  await page.keyboard.press('Enter')
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })
  // A first publish is link-only unless the review says otherwise.
  await expect(page.getByRole('status').filter({ hasText: /^Shared by link\. Only people you send it to can find it\./ })).toBeVisible()
  await expect(page.getByTestId('publication-live')).toBeFocused()

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await tabTo({ page, target: page.getByRole('button', { name: 'Copy link' }) })
  await page.keyboard.press('Enter')
  const href = (await link.getAttribute('href'))!
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(href)
  await expect(page.getByRole('status').filter({ hasText: 'Link copied.' })).toBeVisible()

  await tabTo({ page, target: page.getByRole('button', { name: 'Unpublish', exact: true }) })
  await page.keyboard.press('Enter')
  // The question opens with the safe choice focused; Tab reaches the action.
  await expect(page.getByRole('button', { name: 'Keep it published' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Yes, unpublish' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'Unpublished.' })).toBeVisible()
  const visitor = await browser.newContext()
  const anonymous = await visitor.newPage()
  await anonymous.goto(new URL(href).pathname)
  await expect(anonymous.getByText('This design is not available')).toBeVisible()
  await visitor.close()
})

test('whatever the keyboard reaches shows where focus is, and is not hidden', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'focus' })
  emails.push(email)
  const problems: string[] = []

  await page.goto('/sign-in')
  await walkFocus({ page, name: 'sign-in', problems })
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email, after: requested })
  await page.getByRole('textbox', { name: '6-digit code' }).focus()
  await walkFocus({ page, name: 'code step', problems })
  await page.getByRole('textbox', { name: '6-digit code' }).fill(code)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/studio$/)
  await passTermsGate({ page })
  await walkFocus({ page, name: 'studio list', problems })

  await createTee({ page })
  await expectSaved({ page })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await walkFocus({ page, name: 'editor', problems })

  const designId = new URL(page.url()).searchParams.get('cloud')
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await walkFocus({ page, name: 'publish review', problems })

  expect(problems).toEqual([])
})

test('the steps over the dark scene keep their header on a solid background', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'dark-steps' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')

  for (const step of ['preview', 'share']) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`/create?cloud=${designId}&step=${step}`)
      await expectSaved({ page })
      // Axe can't judge text over a canvas, so check what it can't see first.
      // The studio bar that holds the steps (studio mode: the steps sit in a layout-only row inside it).
      const header = page.locator('[data-studio-part="header"]')
      const background = await header.evaluate((element) => getComputedStyle(element).backgroundColor)
      expect(background, `${step} @${viewport.width}`).not.toMatch(/transparent|\/ 0(\.\d+)?\)|, 0(\.\d+)?\)$/)
      // The header would hide the garment if the scene ran behind it.
      const headerBox = await header.boundingBox()
      const sceneBox = await page.locator('canvas[data-engine]').boundingBox()
      expect(sceneBox!.y, `${step} @${viewport.width}`).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1)
      await expectAccessible({ page, name: `${step} @${viewport.width}` })
    }
  }
})

test('long names and messages never push the page sideways (#163)', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'overflow' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  // The longest title the API accepts, with no spaces to wrap on.
  const longTitle = 'W'.repeat(80)
  const title = page.getByRole('textbox', { name: 'Design name' })
  const renamed = page.waitForResponse(
    (response) => /\/api\/flp\/designs\/[^/]+$/.test(new URL(response.url()).pathname) && response.request().method() === 'PATCH',
  )
  await title.fill(longTitle)
  await title.press('Enter')
  expect((await renamed).status()).toBe(200)

  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    expect(await overflow(), `editor @${viewport.width}`).toBeLessThanOrEqual(0)
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/studio')
  await expect(page.getByRole('listitem').filter({ hasText: longTitle })).toBeVisible()

  // The longest public name, also with nothing to wrap on.
  await page.getByRole('textbox', { name: /Public name/ }).fill('N'.repeat(40))

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    expect(await overflow(), `studio @${viewport.width}`).toBeLessThanOrEqual(0)
  }
})
