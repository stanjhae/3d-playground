import { type Locator, type Page, expect } from '@playwright/test'

import { chooseTool, clothPoint, focusSide, panelCanvas, showPanels, sideButton, stageStill, STUDIO_STAGE } from './helpers'

/**
 * Every side of the Flat view is drawn in its garment's own shape (client,
 * 19 Dec: a zip jacket's sides were plain rectangles). Shared by the desktop
 * (`flat-shapes.spec.ts`) and the phone and tablet (`touch.spec.ts`).
 */

export type SideName = 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve'

/** What lies off the garment on a flat side (`OFF_GARMENT`). */
const OFF = { r: 0xe6, g: 0xe4, b: 0xdf }

/** How much of a side's canvas is off the garment, from its own pixels: 0 is a bare rectangle of cloth, 1 an empty side. */
export async function offGarment(canvas: Locator) {
  return canvas.evaluate((node, off) => {
    const { width, height } = node as HTMLCanvasElement
    const pixels = (node as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height).data
    let count = 0

    for (let at = 0; at < pixels.length; at += 4) {
      count += Math.abs(pixels[at]! - off.r) < 3 && Math.abs(pixels[at + 1]! - off.g) < 3 && Math.abs(pixels[at + 2]! - off.b) < 3 ? 1 : 0
    }

    return count / (width * height)
  }, OFF)
}

/** A side canvas shows cloth in a shape: some of it off the garment, most of it cloth. */
export async function expectShaped(canvas: Locator, what: string) {
  await expect(canvas, what).toHaveAttribute('data-garment-shape', 'shaped', { timeout: 30_000 })
  await expect.poll(() => offGarment(canvas), { message: `${what} is a shape, not a rectangle` }).toBeGreaterThan(0.01)
  expect(await offGarment(canvas), `${what} shows its cloth`).toBeLessThan(0.8)
}

/** Every side in turn, with its thumbnail where the layout has them. */
export async function expectEverySideShaped({ page, garment, sides = ['Front', 'Back', 'Right sleeve', 'Left sleeve'] }: { page: Page; garment: string; sides?: readonly SideName[] }) {
  await showPanels({ page })

  for (const panel of sides) {
    await focusSide({ page, panel })
    await expectShaped(panelCanvas({ page, panel }), `${garment}: ${panel}`)
    const thumb = sideButton({ page, panel }).locator('canvas')

    if ((await thumb.count()) > 0) {
      await expectShaped(thumb, `${garment}: ${panel} thumbnail`)
    }
  }
}

/** Turns the open garment into a Pattern-mode one (signed in only: guests have no Pattern switch) on the Garment step, and waits for its first drape. */
export async function turnOnPattern({ page }: { page: Page }) {
  const toggle = page.getByRole('switch', { name: 'Pattern', exact: true })
  await expect(toggle).toBeVisible()
  await toggle.click()
  // A garment rebuilt from simpler pieces asks first.
  const confirm = page.getByRole('button', { name: 'Turn it on', exact: true })
  const drape = page.getByTestId('pattern-drape-state')
  await expect(confirm.or(drape).first()).toBeVisible()

  if (await confirm.isVisible()) {
    await confirm.click()
  }

  await expect(drape).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
}

/** Turns the 3D view to the garment's back with Graphics up (a press draws nothing), and finds a spot on it. */
export async function backInView({ page }: { page: Page }) {
  await chooseTool({ page, tool: 'Graphics' })
  const threeD = page.getByRole('radiogroup', { name: 'View', exact: true }).getByRole('radio', { name: '3D view' })

  if (await threeD.isVisible()) {
    await threeD.click()
  }

  await expect(page.locator(STUDIO_STAGE)).toBeVisible()
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Back', exact: true }).click()
  await expect.poll(() => clothPoint({ page, panel: 'back' }), { timeout: 30_000 }).not.toBeNull()
  await stageStill({ page })
  return (await clothPoint({ page, panel: 'back', x: 0.5, y: 0.6 }))!
}

/** Pixels of the 3D view tinted towards the outline's red: it is a hairline there, so it reads as a faint pink (as `outline-3d.spec.ts` measures it). */
export async function redOnStage({ page }: { page: Page }) {
  const shot = (await page.locator(STUDIO_STAGE).screenshot({ scale: 'css' })).toString('base64')
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
    let count = 0

    for (let at = 0; at < pixels.length; at += 4) {
      count += pixels[at]! > 120 && pixels[at]! - pixels[at + 1]! > 14 && pixels[at]! - pixels[at + 2]! > 10 ? 1 : 0
    }

    return count
  }, shot)
}

/** Opens a saved design on the first zip jacket (`coat@1`), as those made before 19 Dec are. Signed in, on the dev server (it imports the app's modules). */
export async function openFirstZipJacket({ page, pattern }: { page: Page; pattern: boolean }) {
  const designId = await page.evaluate(async (pattern) => {
    const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
    const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')
    const { startPattern } = await import('/src/lib/pattern/start-pattern.ts')
    const content = createEmptyCanonicalDocument({ templateId: 'coat', version: 1 })

    if (pattern) {
      content.pattern = startPattern({ document: content })!
    }

    const created = await createOwnedDesign({ request: { mutationKey: crypto.randomUUID(), title: 'First zip jacket', content: content as never } })

    if (!created.ok) {
      throw new Error(`create failed: ${created.message}`)
    }

    return created.data.designId
  }, pattern)
  await page.goto(`/create?cloud=${designId}&step=${pattern ? 'select' : 'design'}`)
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 120_000 })

  if (pattern) {
    await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 })
  }

  expect(await jacketVersion({ page })).toBe(1)
}

/** The open design's template version (dev server only). */
export async function jacketVersion({ page }: { page: Page }) {
  return page.evaluate(async () => (await import('/src/lib/editor-store.ts')).getCanonicalDocument().template.version)
}

/** A saved first zip jacket shows its shapes, and shows the new jacket's once moved on to it. */
export async function expectFirstZipJacketShaped({ page, pattern }: { page: Page; pattern: boolean }) {
  await openFirstZipJacket({ page, pattern })
  await chooseTool({ page, tool: 'Draw' })
  await expectEverySideShaped({ page, garment: `zip jacket @1${pattern ? ' in Pattern mode' : ''}` })

  if (!pattern) {
    const before = await offGarment(panelCanvas({ page, panel: 'Left sleeve' }))
    await page.getByRole('button', { name: 'Use the new Zip jacket' }).click()
    await expect.poll(() => jacketVersion({ page })).toBe(2)
    // `showPanels` looks for the front, and the pass above ended on a sleeve.
    await focusSide({ page, panel: 'Front' })
    await expectEverySideShaped({ page, garment: 'zip jacket moved to @2' })
    // The new jacket's print areas differ, so a side still in the old shape would measure the same.
    await expect.poll(async () => Math.abs((await offGarment(panelCanvas({ page, panel: 'Left sleeve' }))) - before)).toBeGreaterThan(0.005)
  }
}
