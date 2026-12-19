import { expect, test } from '@playwright/test'

import {
  cloudDesignCount,
  deleteAccounts,
  expectSaved,
  materialsTab,
  newEmail,
  openPanel,
  signIn,
  startDesign,
} from './helpers'

/**
 * A tap on a garment starts the design without spending a design slot
 * (client review, 17 Dec; `docs/decisions.md`, lazy creation): the studio
 * opens on a draft, nothing is written to the account, the garment can
 * still change, and the first real change makes exactly one design.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a garment tap makes no design until the first change, then exactly one', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'lazy-start' })
  emails.push(email)
  await signIn({ page, email })
  expect(await cloudDesignCount({ page })).toBe(0)

  // Tapped twice, and reloaded: still a draft, nothing in the account.
  await startDesign({ page, garment: 'hoodie' })
  await startDesign({ page, garment: 'hoodie' })
  await page.reload()
  await expect(page.locator('[data-studio-part="tools"]')).toBeVisible({ timeout: 30_000 })
  await expect(page).not.toHaveURL(/cloud=/)
  expect(await cloudDesignCount({ page })).toBe(0)

  // The garment can still change: a draft is not pinned to one.
  await startDesign({ page, garment: 'tee' })
  await expect(page).not.toHaveURL(/cloud=/)
  expect(await cloudDesignCount({ page })).toBe(0)

  // The first real change makes the design, and the studio carries on with it.
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Colour' })
  await page.getByRole('button', { name: 'Oxblood' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/, { timeout: 20_000 })
  await expectSaved({ page })
  expect(await cloudDesignCount({ page })).toBe(1)

  // Later changes save to that one design, through a reload too.
  await page.getByRole('button', { name: 'Navy' }).click()
  await expectSaved({ page })
  const url = page.url()
  await page.reload()
  await expectSaved({ page })
  expect(page.url()).toBe(url)
  expect(await cloudDesignCount({ page })).toBe(1)
})
