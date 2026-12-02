import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectNoCspViolations, expectSaved, newEmail, openPanel, signIn, graphicTile, watchCsp } from './helpers'

/** The description field, off-panel warning, tool hints and example design. */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function openDesign({ page, label, hints = false }: { page: Page; label: string; hints?: boolean }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email, hints })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
}

test('the description takes up to 500 characters, says how many, and is there after a reload', async ({ page }) => {
  await openDesign({ page, label: 'describe' })
  // The note is publishing metadata: it is in the Publish panel, not in the studio bar.
  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Add a description' }).click()
  const box = page.getByRole('textbox', { name: 'Design description' })
  const saved = page.waitForResponse((response) => response.request().method() === 'PATCH')
  await box.fill('x'.repeat(600))
  await expect(box).toHaveValue('x'.repeat(500))
  await expect(page.getByText(/^500 of 500/)).toBeVisible()
  await box.blur()
  expect((await saved).status()).toBe(200)

  await page.reload()
  await expectSaved({ page })
  await expect(page).toHaveURL(/step=share/)
  await page.getByRole('button', { name: 'Description', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Design description' })).toHaveValue('x'.repeat(500))
})

test('a layer mostly off its panel gets a note, which goes when it moves back', async ({ page }) => {
  await openDesign({ page, label: 'offpanel' })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  const note = page.getByText('Most of this is outside its panel')
  await expect(note).toHaveCount(0)

  const x = page.getByRole('textbox', { name: 'Position X, percent of panel' })
  const y = page.getByRole('textbox', { name: 'Position Y, percent of panel' })
  await x.fill('0')
  await x.press('Enter')
  await y.fill('0')
  await y.press('Enter')
  await expect(note).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Layers' }).getByRole('button', { name: /Simple Cross|Mark|Graphic/ }).first()).toBeVisible()

  await x.fill('50')
  await x.press('Enter')
  await y.fill('50')
  await y.press('Enter')
  await expect(note).toHaveCount(0)
})

test('hints come one at a time, stay out of the way, and stay dismissed', async ({ page, context }) => {
  // The card is placed with inline styles: set through the DOM, which the CSP allows (beta audit).
  const violations = await watchCsp({ context })
  await page.setViewportSize({ width: 1366, height: 768 })
  await openDesign({ page, label: 'hints', hints: true })
  await chooseTool({ page, tool: 'Draw' })
  const hint = page.getByRole('complementary', { name: 'Hint' })
  await expect(hint).toContainText('Pick a side')

  // In the tools column, clear of the panels, the garment and the bar's Publish.
  const box = (await hint.boundingBox())!
  for (const locator of [
    page.locator('canvas[aria-label^="Design panel Front"]'),
    page.locator('canvas[data-engine]'),
    page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }),
  ]) {
    const other = (await locator.boundingBox())!
    const overlaps = box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height
    expect(overlaps).toBe(false)
  }

  // The control it is about is outlined: the panels, then the Draw tool (P3).
  // The ring follows on the next frame after the layout settles.
  const ringAround = async (anchor: ReturnType<typeof page.locator>) => {
    await expect(async () => {
      const ring = (await page.locator('[data-hint-ring]').boundingBox())!
      const target = (await anchor.boundingBox())!
      expect(ring.x).toBeLessThanOrEqual(target.x)
      expect(ring.y).toBeLessThanOrEqual(target.y)
      expect(ring.x + ring.width).toBeGreaterThanOrEqual(target.x + target.width)
      expect(ring.y + ring.height).toBeGreaterThanOrEqual(target.y + target.height)
    }).toPass({ timeout: 5_000 })
  }
  await ringAround(page.locator('[data-hint-anchor~="panels"]').last())

  // By keyboard.
  await hint.getByRole('button', { name: 'Got it' }).focus()
  await page.keyboard.press('Enter')
  await expect(hint).toContainText('Draw')
  await ringAround(page.getByRole('radiogroup', { name: 'Tools' }).getByRole('radio', { name: 'Draw', exact: true }))

  // The Draw hint is about Draw: with Text open the next hint shows, and Draw's comes back with Draw.
  await chooseTool({ page, tool: 'Text' })
  await expect(hint).toContainText('Add words and graphics')
  await expect(hint).not.toContainText('Draw on a panel')
  await chooseTool({ page, tool: 'Draw' })
  await expect(hint).toContainText('Draw on a panel')
  await page.reload()
  await expectSaved({ page })
  await expect(hint).toContainText('Draw')

  await hint.getByRole('button', { name: 'Hide all hints' }).click()
  await expect(hint).toHaveCount(0)
  await page.reload()
  await expectSaved({ page })
  await expect(hint).toHaveCount(0)
  expectNoCspViolations({ violations })
})

test('on a phone the hint is one line with Got it, and its text opens with More', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openDesign({ page, label: 'hints-phone', hints: true })
  const hint = page.getByRole('complementary', { name: 'Hint' })
  await expect(hint).toContainText('Pick a side')
  const more = hint.getByRole('button', { name: 'More' })
  const text = page.locator(`[id="${await more.getAttribute('aria-controls')}"]`)
  await expect(text).toBeHidden()
  // One line: the title, More and Got it, not half the tool sheet.
  expect((await hint.boundingBox())!.height).toBeLessThan(72)
  expect(await hint.getByRole('button', { name: 'Got it' }).count()).toBe(1)

  await more.click()
  await expect(text).toBeVisible()
  await expect(hint.getByRole('button', { name: 'Less' })).toHaveAttribute('aria-expanded', 'true')
  await expect(hint.getByRole('button', { name: 'Hide all hints' })).toBeVisible()

  // Got it moves on, folded again.
  await hint.getByRole('button', { name: 'Got it' }).click()
  await expect(hint).not.toContainText('Pick a side')
  await expect(hint.getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false')
})

test('the example opens as a private copy, and changing one copy leaves another alone', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'example' })
  emails.push(email)
  await signIn({ page, email })

  const open = async () => {
    await page.goto('/studio')
    await page.getByRole('button', { name: 'Start from an example' }).click()
    await expect(page).toHaveURL(/\/create\?/)
    await expectSaved({ page })
    return new URL(page.url()).searchParams.get('cloud')!
  }
  const details = (id: string) =>
    page.evaluate(async (designId) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${designId}`, { headers: { Authorization: `Bearer ${token}` } })
      return response.json()
    }, id)

  const first = await open()
  const second = await open()
  expect(first).not.toBe(second)
  const before = await details(first)
  expect(before).toMatchObject({ title: 'Example design', visibility: 'private' })

  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('MINE')
  await page.getByPlaceholder('Your text').press('Enter')
  await expect.poll(async () => (await details(second)).headSeq, { timeout: 20_000 }).toBeGreaterThan(1)
  expect((await details(first)).head.content).toEqual(before.head.content)
})

test('garment details are in the graphics library, and a zip goes on the tee', async ({ page }) => {
  // Tester, 22 Nov: zips, buttons and snaps, stitching, collars, pockets and holes.
  test.setTimeout(120_000)
  const email = newEmail({ label: 'details' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })

  await page.getByRole('group', { name: 'Graphic categories' }).getByRole('button', { name: 'Details' }).click()
  const library = page.getByRole('list', { name: 'Graphics library' })
  for (const label of ['Centre Zip', 'Button', 'Snap Row', 'Double Topstitch', 'Patch Pocket', 'Polo Collar', 'Rip', 'Frayed Edge']) {
    await expect(library.getByRole('button', { name: label, exact: true })).toBeVisible()
  }

  await graphicTile({ page, label: 'Centre Zip' }).click()
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
          const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
          const panels = (await response.json()).head.content.panels as Record<string, { layers: { kind: string; assetId?: string }[] }>
          return Object.values(panels).flatMap((panel) => panel.layers).find((layer) => layer.kind === 'image')?.assetId ?? null
        }, designId),
      { timeout: 20_000 },
    )
    .toBe('asset_lib_detail-zip-centre')
})
