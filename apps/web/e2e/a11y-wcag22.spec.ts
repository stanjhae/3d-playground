import { type Page, expect, test } from '@playwright/test'

import { A11Y_VIEWPORTS, publishTee, wcagViolations } from './a11y'
import { chooseTool, deleteAccounts, expectSaved, materialsTab, newEmail, openPanel, signIn } from './helpers'

/**
 * WCAG 2.2 AA across the product (workstream K, 6 Dec): every main page and
 * the studio's states, scanned by axe at the collaborator's 1366×768 and at
 * a 375×812 phone. Any violation fails, whatever axe calls its impact. Each
 * test gathers every state's findings before it fails, so one run lists all
 * of them.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

for (const viewport of A11Y_VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`

  test.describe(size, () => {
    test.use({ viewport })

    test(`public pages meet WCAG 2.2 AA at ${size}`, async ({ page, request }) => {
      test.setTimeout(240_000)
      const found: string[] = []
      const scan = async (name: string) => found.push(...(await wcagViolations({ page, name: `${name} @${size}` })))

      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.locator('#faq details').evaluateAll((items) => items.forEach((item) => item.setAttribute('open', '')))
      await scan('landing')

      await page.goto('/sign-in')
      await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible()
      await scan('sign-in')

      // Two published tees, so Vote has something to compare and the ranking a row.
      const email = newEmail({ label: `a11y-public-${viewport.width}` })
      emails.push(email)
      await signIn({ page, email })
      const { slug, token } = await publishTee({ page, request })
      await publishTee({ page, request })
      const handle = `a11y-${viewport.width}-${Date.now().toString(36)}`
      expect(
        (await request.post('/api/flp/profile', { headers: { Authorization: `Bearer ${token}` }, data: { handle, profilePublic: true } })).status(),
      ).toBe(200)

      await page.goto('/studio')
      await expect(page.getByRole('listitem').first()).toBeVisible()
      await scan('My Studio, with designs')

      await page.goto(`/s/${slug}`)
      await expect(page.getByRole('group', { name: 'Share', exact: true })).toBeVisible()
      await scan('share page')

      await page.evaluate(() => localStorage.removeItem('flv.vote.comparePromoDismissed'))
      await page.goto('/vote')
      await expect(page.getByRole('heading', { name: 'Vote', exact: true })).toBeVisible()
      await expect(page.getByTestId('compare-promo')).toBeVisible()
      await scan('vote, with the Compare two promo')

      await page.getByTestId('compare-toggle').click()
      await expect(page).toHaveURL(/mode=compare/)
      await scan('vote, compare two')

      await page.goto('/ranking')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await scan('ranking')

      await page.goto(`/u/${handle}`)
      await expect(page.getByTestId('follower-count')).toBeVisible()
      await scan('profile')

      expect(found).toEqual([])
    })

    test(`the studio meets WCAG 2.2 AA in every tool and state at ${size}`, async ({ page }) => {
      test.setTimeout(300_000)
      const found: string[] = []
      const scan = async (name: string) => found.push(...(await wcagViolations({ page, name: `${name} @${size}` })))
      const phone = viewport.width < 768

      const email = newEmail({ label: `a11y-studio-${viewport.width}` })
      emails.push(email)
      await signIn({ page, email })
      await page.getByRole('button', { name: 'Create a T-shirt' }).click()
      await expectSaved({ page })
      const designId = new URL(page.url()).searchParams.get('cloud')!
      const bar = page.getByTestId('selection-actions')

      for (const tool of ['Draw', 'Text', 'Graphics', 'Upload'] as const) {
        await chooseTool({ page, tool })
        await scan(`studio, ${tool}`)
      }

      await expect(bar).toBeVisible()
      await scan('selection bar, nothing selected')

      await chooseTool({ page, tool: 'Text' })
      const type = page.getByPlaceholder('Your text')
      await type.fill('ONE')
      await type.press('Enter')
      await expectSaved({ page })
      await scan('selection bar, one item')

      await type.fill('TWO')
      await type.press('Enter')
      await expectSaved({ page })
      // Esc leaves the type field; ⌘A then picks both words on the side.
      await type.press('Escape')
      await page.keyboard.press('ControlOrMeta+a')
      await expect(page.getByRole('toolbar', { name: 'Actions for 2 items' })).toBeVisible()
      await scan('selection bar, several items')
      await page.keyboard.press('Escape')

      // The Layers & history dock, both ways (a desktop column only).
      const dock = page.locator('[data-studio-part="layers"]').getByRole('button', { name: 'Layers & history' })

      if (!phone && (await dock.isVisible())) {
        if ((await dock.getAttribute('aria-expanded')) !== 'true') {
          await dock.click()
        }
        await scan('layers dock, open')
        await dock.click()
        await expect(dock).toHaveAttribute('aria-expanded', 'false')
        await scan('layers dock, folded')
        await dock.click()
      }

      await openPanel({ page, name: 'Materials' })

      for (const tab of ['Colour', 'Fabric', 'Surface'] as const) {
        await materialsTab({ page, name: tab })
        await scan(`materials, ${tab}`)
      }

      await openPanel({ page, name: 'Publish' })

      for (const [button, dialog] of [
        ['About PNG', 'About Image (PNG)'],
        ['About GLB', 'About 3D model (GLB)'],
        ['About PDF', 'About Spec sheet (PDF)'],
      ] as const) {
        await page.getByRole('button', { name: button, exact: true }).click()
        await expect(page.getByRole('dialog', { name: dialog })).toBeVisible()
        await scan(`downloads, ${button} open`)
        await page.keyboard.press('Escape')
      }

      // Try-on: the avatar picker sits beside the preview at desktop width.
      await page.goto(`/create?cloud=${designId}&step=preview`)
      await expectSaved({ page })
      await scan('preview')
      const avatars = page.getByRole('radiogroup', { name: 'Avatar filter' })

      if (await avatars.isVisible()) {
        await page.getByRole('button', { name: 'Tall · Male', exact: true }).click()
        await scan('avatar picker, a figure on')
        const ghost = page.getByRole('switch', { name: /ghost/i }).or(page.getByRole('button', { name: /ghost/i })).first()

        if (await ghost.isVisible()) {
          await ghost.click()
          await scan('avatar picker, Ghost mode')
        }
      }

      // Pattern mode, from the Garment step.
      await page.goto(`/create?cloud=${designId}&step=select`)
      await expectSaved({ page })
      await scan('garment step')
      await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
      await expect(page.getByTestId('pattern-editor')).toBeVisible({ timeout: 30_000 })
      await scan('pattern mode')

      expect(found).toEqual([])
    })
  })
}
