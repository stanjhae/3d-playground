import { type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, openPanel, publishWithPlaceholders, signIn } from './helpers'

/**
 * The jackets baked from our own patterns (15 Dec): each is picked under
 * Outerwear, starts with its own trims (collar, zip or buttons, pockets),
 * takes a virtual shoot, publishes, and its share page loads the model.
 */
const JACKETS = [
  { id: 'bomber', label: 'Bomber jacket', button: 'Create a bomber jacket', collar: 'rib', fittings: ['zip'], pockets: 0, buttons: 0 },
  { id: 'trucker', label: 'Trucker jacket', button: 'Create a trucker jacket', collar: 'shirt', fittings: [], pockets: 4, buttons: 8 },
  { id: 'field', label: 'Field jacket', button: 'Create a field jacket', collar: 'rib', fittings: ['zip'], pockets: 4, buttons: 0 },
]

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function savedContent({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head.content as {
      template: { id: string; version: number }
      trims?: { collar?: { style: string }; fittings?: Array<{ kind: string }>; pockets?: unknown[]; buttons?: unknown[] }
    }
  }, designId)
}

for (const jacket of JACKETS) {
  test(`${jacket.label}: picked under Outerwear, starts with its trims, shoots, publishes and shares`, async ({ page, browser }) => {
    test.setTimeout(300_000)
    const email = newEmail({ label: jacket.id })
    emails.push(email)
    await signIn({ page, email })

    await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Create' }).click()
    await expect(page.getByRole('heading', { name: 'Start a new design' })).toBeVisible()
    const garments = page.getByRole('radiogroup', { name: 'Garment' })
    const tile = garments.getByRole('radio', { name: new RegExp(`^${jacket.label}`) })
    // Its own baked picture, not the drawn glyph.
    await expect(tile.locator(`img[data-garment-picture="${jacket.id}"]`)).toBeAttached()
    await tile.click()
    const model = page.waitForResponse((response) => new URL(response.url()).pathname === `/models/${jacket.id}.glb`)
    await page.getByRole('button', { name: jacket.button }).click()
    await expect(page).toHaveURL(/\/create\?cloud=/)
    await expectSaved({ page })
    expect((await model).status()).toBe(200)
    await expect(page.getByRole('img', { name: '3D preview' })).toBeAttached({ timeout: 30_000 })

    const content = await savedContent({ page })
    expect(content.template).toEqual({ id: jacket.id, version: 1 })
    expect(content.trims?.collar?.style).toBe(jacket.collar)
    expect((content.trims?.fittings ?? []).map((fitting) => fitting.kind).sort()).toEqual(jacket.fittings)
    expect(content.trims?.pockets ?? []).toHaveLength(jacket.pockets)
    expect(content.trims?.buttons ?? []).toHaveLength(jacket.buttons)

    // A virtual shoot on the figure.
    await openPanel({ page, name: 'Publish' })
    const shoot = page.getByTestId('virtual-shoot')
    await expect(shoot).toBeVisible()
    await shoot.getByRole('button', { name: 'Take shots' }).click()
    const sheet = page.getByRole('dialog', { name: 'Contact sheet' })
    await expect(sheet).toBeVisible({ timeout: 90_000 })
    await expect(sheet.getByRole('img', { name: 'Front shot of the design' })).toBeVisible()
    await expect(sheet.getByRole('img', { name: "The design's flat sides" })).toBeVisible()
    await page.keyboard.press('Escape')

    // Published, its share page loads the jacket's own model.
    const slug = await publishWithPlaceholders({ page })
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
      Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
    })
    const visitor = await context.newPage()
    const shared = visitor.waitForResponse((response) => new URL(response.url()).pathname === `/models/${jacket.id}.glb`)
    await visitor.goto(`/s/${slug}`)
    await expect(visitor.getByTestId('share-stage')).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
    expect((await shared).status()).toBe(200)
    await expect(visitor.getByRole('alert').filter({ hasText: /cannot open|went wrong/i })).toHaveCount(0)
    await context.close()
  })
}
