import { expect, type Page, test } from '@playwright/test'

import { chooseTool, clothPoint, createTee, expectSaved, materialsTab, newEmail, openPanel, signIn, stageStill, STUDIO_STAGE } from './helpers'

/**
 * The print stays on the 3D garment through every change of its cloth
 * (client, 19 Dec): ink, text and graphics made in the Flat view were
 * missing in 3D, a fabric change "removed" the design, and with a Chevron
 * base a tap on Knit turned the garment plain. Each rebuilt cloth material
 * came without the print's shader (`apply-ink.ts`). Shared by the phone
 * (`touch.spec.ts`, `chromium-touch`) and the desktop (`print-survives.spec.ts`).
 *
 * The print is read from the 3D canvas's own pixels: a Chevron base pattern
 * in two far-apart colours is busy cloth, where the plain garment is smooth.
 */

/**
 * How busy the 3D front is: the spread of brightness over a patch of its
 * middle, read from the canvas's pixels at the points the canvas itself
 * says are on the front (`flvPanelPointAt`), so no edge or background counts.
 */
export async function frontBusyness({ page }: { page: Page }) {
  await expectSaved({ page })
  await stageStill({ page })
  const stage = page.locator(STUDIO_STAGE)
  const centre = await clothPoint({ page, panel: 'front', x: 0.5, y: 0.45 })
  expect(centre, 'the front is in view').not.toBeNull()
  const spots = await stage.evaluate((node, at) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    const reach = Math.min(rect.width, rect.height) * 0.12
    const found: { x: number; y: number }[] = []

    for (let dy = -reach; dy <= reach; dy += 2) {
      for (let dx = -reach; dx <= reach; dx += 2) {
        // Near the cloth (`studio-camera-glide.ts`), the front runs on past the stage's edge, where nothing is drawn.
        if (at.x + dx < rect.left || at.x + dx >= rect.right - 1 || at.y + dy < rect.top || at.y + dy >= rect.bottom - 1) {
          continue
        }

        const point = probe(at.x + dx, at.y + dy)

        // Well inside the front, clear of its seams.
        if (point?.panel === 'front' && point.x > 0.15 && point.x < 0.85 && point.y > 0.15 && point.y < 0.85) {
          found.push({ x: Math.round(at.x + dx - rect.left), y: Math.round(at.y + dy - rect.top) })
        }
      }
    }

    return found
  }, centre!)
  expect(spots.length, 'enough of the front is in view').toBeGreaterThan(100)
  // A few frames after the still view, so the last change is drawn.
  await page.waitForTimeout(400)
  const shot = await stage.screenshot({ scale: 'css' })

  return page.evaluate(
    async ({ data, spots }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      const light = spots.map(({ x, y }) => {
        const at = (y * image.width + x) * 4
        return 0.2126 * pixels[at]! + 0.7152 * pixels[at + 1]! + 0.0722 * pixels[at + 2]!
      })
      const mean = light.reduce((sum, value) => sum + value, 0) / light.length
      return Math.sqrt(light.reduce((sum, value) => sum + (value - mean) ** 2, 0) / light.length)
    },
    { data: shot.toString('base64'), spots },
  )
}

/**
 * Below this the front is plain cloth (it read 2-13 through every change
 * while the print was lost); the Chevron print reads 50-100.
 */
export const PRINTED = 30

/** The 3D garment, not the flat sides, on a phone's Draw step. */
export async function show3d({ page }: { page: Page }) {
  const garment = page.getByRole('radio', { name: '3D view' })

  if ((await garment.isVisible()) && (await garment.getAttribute('aria-checked')) !== 'true') {
    await garment.click()
  }

  await expect(page.locator(STUDIO_STAGE)).toBeVisible()
}

async function expectPrinted({ page, after }: { page: Page; after: string }) {
  await show3d({ page })
  const busy = await frontBusyness({ page })
  await test.info().attach(`front after ${after}`, { body: await page.locator(STUDIO_STAGE).screenshot(), contentType: 'image/png' })
  expect.soft(busy, `the print still shows on the 3D front after ${after}`).toBeGreaterThan(PRINTED)
}

/** Screenshot of the page for the PR's evidence, when `PRINT_EVIDENCE` names a folder. */
async function evidence({ page, name }: { page: Page; name: string }) {
  const folder = process.env.PRINT_EVIDENCE

  if (folder) {
    await page.screenshot({ path: `${folder}/${name}.png` })
  }
}

/**
 * A new tee, or the same in Pattern mode, with a Chevron base; then every
 * change of its cloth and of step, the print read off the 3D front after each.
 */
export async function printSurvivesEveryChange({ page, emails, pattern }: { page: Page; emails: string[]; pattern: boolean }) {
  const email = newEmail({ label: pattern ? 'print-pattern' : 'print-model' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  const tag = `${pattern ? 'pattern' : 'model'}-${(page.viewportSize()?.width ?? 0) < 768 ? 'phone' : 'desktop'}`

  if (pattern) {
    await openPanel({ page, name: 'Garment' })
    const toggle = page.getByRole('switch', { name: 'Pattern', exact: true })
    await toggle.click()
    await expect(toggle).toBeChecked({ timeout: 30_000 })
    await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
    await expectSaved({ page })
  }

  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Colour' })
  await show3d({ page })
  const plain = await frontBusyness({ page })
  expect(plain, 'the plain front is smooth').toBeLessThan(PRINTED)

  // The client's case (clip 23.46.16): a Chevron base, then a tap on Knit.
  await page.getByRole('button', { name: 'Chevron', exact: true }).click()
  await expect(page.getByRole('button', { name: /Chevron$/ })).toHaveAttribute('aria-pressed', 'true')
  await expectPrinted({ page, after: 'the Chevron base' })
  await materialsTab({ page, name: 'Surface' })
  await page.getByRole('group', { name: 'Surface' }).getByRole('button', { name: 'Knit', exact: true }).click()
  await expectPrinted({ page, after: 'Surface Knit (the client’s case)' })
  await evidence({ page, name: `${tag}-chevron-knit` })

  // A colour.
  await materialsTab({ page, name: 'Colour' })
  await page.getByRole('button', { name: 'Brass' }).first().click()
  await expectPrinted({ page, after: 'a colour change' })

  // A fabric.
  await materialsTab({ page, name: 'Fabric' })
  await page.getByTestId('fabric-chooser').getByRole('button', { name: 'Denim' }).click()
  await expect(page.getByTestId('garment-material')).toHaveAttribute('data-map-id', 'denim-twill')
  await expectPrinted({ page, after: 'a fabric change' })
  await evidence({ page, name: `${tag}-fabric` })

  // Every Surface choice.
  await materialsTab({ page, name: 'Surface' })
  const surfaces = page.getByRole('group', { name: 'Surface' }).getByRole('button')
  const names = await surfaces.allTextContents()
  expect(names.length).toBeGreaterThan(3)

  for (let index = 0; index < names.length; index += 1) {
    await surfaces.nth(index).click()
    await expectPrinted({ page, after: `Surface ${names[index]!.trim()}` })
  }

  // Into Draw, out to Garment, and back.
  await chooseTool({ page, tool: 'Draw' })
  await expectPrinted({ page, after: 'opening Draw' })
  await openPanel({ page, name: 'Garment' })
  await expectPrinted({ page, after: 'leaving Draw for Garment' })
  await chooseTool({ page, tool: 'Draw' })
  await expectPrinted({ page, after: 'coming back to Draw' })
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Colour' })
  await page.getByRole('button', { name: 'Brass' }).first().click()
  await page.getByRole('button', { name: 'White' }).first().click()
  await expectPrinted({ page, after: 'a colour change after Draw' })
  await evidence({ page, name: `${tag}-after-draw` })
}
