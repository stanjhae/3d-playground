import { test } from '@playwright/test'

import { chiffonIsSeeThrough, printShowsOnSheerCloth, surfacesDiffer } from './cloth-look'
import { deleteAccounts } from './helpers'

/** Fabrics and Surfaces that look like themselves, on the desktop (client, 17 Dec). The phone runs the same in `touch.spec.ts`. */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('chiffon lets the background through and cotton does not', async ({ page }) => {
  test.setTimeout(240_000)
  await chiffonIsSeeThrough({ page, emails })
})

test('Surfaces differ with the whole garment in view, and no button puts the fabric’s own colour back', async ({ page }) => {
  test.setTimeout(180_000)
  await surfacesDiffer({ page, emails })
})

test('a print still shows on sheer and glossy cloth, and under another Surface', async ({ page }) => {
  test.setTimeout(240_000)
  await printShowsOnSheerCloth({ page, emails })
})
