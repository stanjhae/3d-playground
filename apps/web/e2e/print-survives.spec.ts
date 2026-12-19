import { test } from '@playwright/test'

import { deleteAccounts } from './helpers'
import { printSurvivesEveryChange } from './print-survives'

/**
 * The print stays on the 3D garment through every cloth and step change, on
 * the desktop (client, 19 Dec). The phone runs the same in `touch.spec.ts`.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('the print stays on the 3D garment through colour, fabric, every Surface and the Draw step', async ({ page }) => {
  test.setTimeout(240_000)
  await printSurvivesEveryChange({ page, emails, pattern: false })
})

test('the print stays on the 3D garment of a Pattern-mode design through the same changes', async ({ page }) => {
  test.setTimeout(300_000)
  await printSurvivesEveryChange({ page, emails, pattern: true })
})
