import { expect, test } from '@playwright/test'

import { createTee, deleteAccounts, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * The Publish step (client review, 21 Dec): one continuous scroll that ends
 * with Publish and "Save privately" side by side, so publishing does not
 * look like the only way on; and "Colour versions for voters" lives here,
 * said for what it is (alternative colourways voters choose between, not a
 * gradient), and no longer under Colour & fabric. Runs on `chromium`,
 * `chromium-touch` and `ipad`.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('Publish and Save privately end one scroll side by side, and colour versions for voters are on the Publish step', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'publish-step' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page, tool: null })
  await expectSaved({ page })
  const phone = page.viewportSize()!.width < 768

  // Not under Colour & fabric any more.
  await openPanel({ page, name: 'Colour & fabric', tap: phone })
  await expect(page.getByRole('region', { name: 'Colour versions for voters' })).toHaveCount(0)

  await page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }).click()
  const versions = page.getByRole('region', { name: 'Colour versions for voters' })
  await expect(versions).toBeVisible()
  await expect(versions).toContainText('not a gradient')
  await expect(page.getByTestId('colourways')).toHaveCount(1)

  const tools = page.locator('[data-studio-part="tools"]')
  const publish = page.locator('[data-studio-part="publish"]')
  if (phone) {
    // One scroll: the publish panel is the end of the tools, not a strip that scrolls on its own.
    expect(await publish.evaluate((node) => Boolean(node.closest('[data-studio-part="tools"]')))).toBe(true)
    expect(await publish.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1)
    // Still a named stop for a keyboard (#605).
    await expect(page.getByRole('group', { name: 'Publish panel' })).toHaveAttribute('tabindex', '0')
    await tools.evaluate((node) => node.scrollTo({ top: node.scrollHeight }))
  }

  const go = publish.getByRole('button', { name: 'Publish…' })
  const keep = publish.getByRole('button', { name: 'Save privately' })
  await expect(go).toBeEnabled({ timeout: 20_000 })
  await expect(keep).toBeEnabled()
  await go.scrollIntoViewIfNeeded()
  await expect(go).toBeInViewport()
  await expect(keep).toBeInViewport()
  const a = (await go.boundingBox())!
  const b = (await keep.boundingBox())!
  // Side by side: one row, about the same size, neither hidden behind the other.
  expect(Math.abs(a.y - b.y)).toBeLessThan(4)
  expect(Math.abs(a.height - b.height)).toBeLessThan(4)
  expect(a.x + a.width <= b.x || b.x + b.width <= a.x).toBe(true)
  expect(Math.min(a.width, b.width) / Math.max(a.width, b.width)).toBeGreaterThan(0.6)
  // Nothing comes after them: they end the scroll.
  if (phone) {
    const end = await tools.evaluate((node) => node.getBoundingClientRect().bottom)
    expect(end - (a.y + a.height)).toBeLessThan(160)
  }

  // Save privately still goes to My Studio.
  await keep.click()
  await expect(page).toHaveURL(/\/studio/)
})
