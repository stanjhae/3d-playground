import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, latestCode, newEmail } from './helpers'

/**
 * A signed-out visitor's studio, after the beginner and tech audits of 10 Dec:
 *
 * - The landing hands over only what the visitor added, on the tee a new
 *   design opens on (it opened a code-built tee with the house art on it).
 * - A guest's draft reopens after a reload as it was: the same garment, its
 *   marks and the real model, with no "older version" notice (a hoodie or a
 *   gown came back blank; a tee came back on the code-built tee).
 * - Signing in takes the draft into the account intact.
 * - A blank first run opens on the layout starters with one line of help;
 *   the hints follow once something is on; the pattern tools are folded.
 * - Garment tabs only show a category; a card picks the garment.
 */

const emails: string[] = []
test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const scene = (page: Page) => page.getByRole('img', { name: /^3D preview: / })

/** What the studio has open, read from its own store (the dev server serves the app's modules). */
async function opened(page: Page) {
  return page.evaluate(async () => {
    const { getCanonicalDocument, useEditorStore } = await import('/src/lib/editor-store.ts')
    const { currentTemplateFor } = await import('/src/lib/template-manifest.ts')
    const document = getCanonicalDocument()
    return {
      garmentId: useEditorStore.getState().garmentId,
      modelSrc: useEditorStore.getState().document.modelSrc ?? null,
      template: document.template,
      current: currentTemplateFor({ templateId: document.template.id }).version,
      layers: Object.values(document.panels).flatMap((panel) => panel.layers).length,
      notes: useEditorStore.getState().importNotes.length,
    }
  })
}

async function pickGarment({ page, tab, name }: { page: Page; tab: string; name: string }) {
  await page.getByRole('button', { name: tab, exact: true }).click()
  await page.getByRole('navigation', { name: 'Garment gallery' }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
}

async function addWord({ page, word }: { page: Page; word: string }) {
  await page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Text', exact: true }).click()
  await page.getByPlaceholder('Your text').fill(word)
  await page.getByPlaceholder('Your text').press('Enter')
  await expect(scene(page)).toHaveAccessibleDescription(new RegExp(`“${word}”`))
}

/** Long enough for the studio's 800 ms guest autosave to have written the draft. */
async function draftSaved(page: Page) {
  await page.waitForTimeout(1_800)
}

test.describe('as a guest', () => {
  test.skip(({ hasTouch }) => hasTouch, 'Desktop journeys.')

  test('the landing sketch opens on the real tee with only what the visitor added', { tag: '@dev-server' }, async ({ page }) => {
    // The landing's Live Demo is off unless VITE_FLP_LANDING_DEMO=true (`landing-flags.ts`).
    test.skip(process.env.VITE_FLP_LANDING_DEMO !== 'true', 'The landing demo is off (VITE_FLP_LANDING_DEMO): run with E2E_FLAGS=every')
    test.setTimeout(120_000)
    await page.goto('/')
    const dock = page.locator('[data-hero-dock]')
    await expect(page.getByText('Live', { exact: true })).toBeVisible({ timeout: 60_000 })
    await dock.getByRole('button', { name: 'Draw', exact: true }).click()
    const pad = (await dock.locator('canvas').boundingBox())!
    await page.mouse.move(pad.x + pad.width * 0.3, pad.y + pad.height * 0.3)
    await page.mouse.down()
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(pad.x + pad.width * (0.3 + step * 0.03), pad.y + pad.height * (0.3 + step * 0.03))
    }
    await page.mouse.up()

    await page.getByRole('link', { name: 'Start creating' }).first().click()
    await expect(page).toHaveURL(/\/create\?step=design/)

    // One drawing: none of the landing's own cross, flames, FLV or crown.
    await expect(scene(page)).toHaveAccessibleDescription('3D preview of your design. Front: 1 drawing.')
    const studio = await opened(page)
    expect(studio.layers).toBe(1)
    expect(studio.template).toEqual({ id: 'tee-crew-short', version: studio.current })
    expect(studio.modelSrc).toMatch(/^\/models\/tee-real[^/]*\.glb$/)
    expect(studio.notes).toBe(0)
    // Not the code-built tee's flat side, and nothing to undo: it is where they start.
    await expect(page.getByText('Collar · doesn’t print')).toHaveCount(0)
    await expect(page.getByText("Collar · doesn't print")).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  })

  for (const { tab, name } of [
    { tab: 'Tops', name: 'Tee' },
    { tab: 'Tops', name: 'Hoodie' },
    { tab: 'Dresses', name: 'Gown' },
  ]) {
    test(`a ${name.toLowerCase()} draft comes back after a reload, words and model intact`, { tag: '@dev-server' }, async ({ page }) => {
      test.setTimeout(120_000)
      await page.goto('/create?step=select')
      await pickGarment({ page, tab, name })
      await addWord({ page, word: 'HOOD' })
      const before = await opened(page)
      await draftSaved(page)

      await page.reload()
      await expect(scene(page)).toHaveAccessibleName(new RegExp(name.toLowerCase()))
      await expect(scene(page)).toHaveAccessibleDescription(/“HOOD”/)
      const after = await opened(page)
      expect(after).toEqual(before)
      expect(after.template.version).toBe(after.current)
      // It is their own work, not an import.
      await expect(page.getByText(/older version|stay on the original|placed on the current template/)).toHaveCount(0)
    })
  }

  test('signing in takes the guest design into the account intact', async ({ page }) => {
    test.setTimeout(150_000)
    const email = newEmail({ label: 'guest-adopt' })
    emails.push(email)
    await page.goto('/create?step=select')
    await pickGarment({ page, tab: 'Tops', name: 'Hoodie' })
    await addWord({ page, word: 'MINE' })
    await draftSaved(page)

    await page.goto(`/sign-in?returnTo=${encodeURIComponent('/create?step=design')}`)
    const requested = Date.now() - 2_000
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await page.getByRole('button', { name: 'Email me a code' }).click()
    await page.getByRole('textbox', { name: '6-digit code' }).fill(await latestCode({ email, after: requested }))
    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+/, { timeout: 60_000 })
    const accept = page.getByRole('button', { name: 'Accept and continue' })
    await accept.or(scene(page)).first().waitFor({ timeout: 30_000 })
    if (await accept.isVisible()) {
      await accept.click()
    }

    const designId = new URL(page.url()).searchParams.get('cloud')!
    const head = await page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      return (await response.json()).head.content as {
        template: { id: string }
        panels: Record<string, { layers: Array<{ kind: string; content?: string }> }>
      }
    }, designId)
    expect(head.template.id).toMatch(/hoodie/)
    expect(Object.values(head.panels).flatMap((panel) => panel.layers).map((layer) => layer.content)).toEqual(['MINE'])
    await expect(scene(page)).toHaveAccessibleDescription(/“MINE”/)
  })

  test('a blank first run starts with the layouts and one line, then the hints follow', async ({ page }) => {
    // The suite starts with hints hidden (playwright.config.ts); a guest's first visit has them.
    await page.addInitScript(() => window.localStorage.removeItem('flp-hints-dismissed'))
    await page.goto('/')
    await page.getByRole('link', { name: 'Start creating' }).first().click()
    await expect(page).toHaveURL(/\/create\?step=design/)

    const firstRun = page.getByRole('region', { name: 'Start with a look' })
    await expect(firstRun).toBeVisible()
    await expect(firstRun).toContainText('Click a graphic or type a word — it lands on your tee. Drag the tee to turn it, or pick Draw to draw on it.')
    // Graphics, not Draw: a drag on the tee turns it, as the line says.
    await expect(page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Graphics', exact: true })).toBeChecked()
    // One line of help at a time: no hint card over it.
    await expect(page.getByRole('complementary', { name: 'Hint' })).toHaveCount(0)

    await firstRun.getByRole('button', { name: /^Statement/ }).click()
    await expect(firstRun).toHaveCount(0)
    // Guests get the open tool's tip too (Graphics, the first run's tool).
    const hint = page.getByRole('complementary', { name: 'Hint' })
    await expect(hint).toContainText('Find a graphic')

    // On the garment step the pattern tools are folded away for a beginner.
    await page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Garment', exact: true }).click()
    const advanced = page.getByRole('button', { name: /^Change the shape \(advanced\)/ })
    await expect(advanced).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByText('Reshape the garment’s real pieces', { exact: false })).toHaveCount(0)
    await advanced.click()
    await expect(advanced).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByText('Reshape the garment’s real pieces', { exact: false })).toBeVisible()
  })

  test('a garment tab only shows its category; a card picks the garment', async ({ page }) => {
    await page.goto('/create?step=select')
    await expect(scene(page)).toHaveAccessibleName(/ tee, /)
    await page.getByRole('button', { name: 'Dresses', exact: true }).click()
    const gallery = page.getByRole('navigation', { name: 'Garment gallery' })
    await expect(gallery.getByRole('button', { name: /^Gown/ })).toBeVisible()
    // Still the tee: looking is not choosing.
    await expect(scene(page)).toHaveAccessibleName(/ tee, /)
    await expect(gallery.getByRole('button', { pressed: true })).toHaveCount(0)
    await gallery.getByRole('button', { name: /^Gown/ }).click()
    await expect(scene(page)).toHaveAccessibleName(/ gown, /)
  })
})
