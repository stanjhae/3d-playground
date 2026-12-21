import { type Page, expect } from '@playwright/test'

import { expectSaved, STUDIO_STAGE, stageStill } from './helpers'

/** Printed 2D in Sewing pattern & pockets: shared by garment-step.spec.ts (desktop) and touch.spec.ts (phone). */

/** What the 3D garment shows, as it stands: the stage's own pixels, without the handles and bars drawn over it. */
async function garmentPixels({ page }: { page: Page }) {
  await stageStill({ page })
  const box = (await page.locator(STUDIO_STAGE).boundingBox())!
  // The middle of the stage, where the garment is.
  const clip = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.2, width: box.width * 0.5, height: box.height * 0.55 }
  return (await page.screenshot({ clip, scale: 'css', animations: 'disabled' })).toString('base64')
}

/** The share of pixels that differ clearly between two pictures of the same size. */
async function changedShare({ page, before, after }: { page: Page; before: string; after: string }) {
  return page.evaluate(
    async ([first, second]) => {
      const read = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height).data
      }
      const [a, b] = [await read(first!), await read(second!)]
      let changed = 0

      for (let at = 0; at < a.length; at += 4) {
        changed += Math.abs(a[at]! - b[at]!) + Math.abs(a[at + 1]! - b[at + 1]!) + Math.abs(a[at + 2]! - b[at + 2]!) > 60 ? 1 : 0
      }

      return changed / (a.length / 4)
    },
    [before, after],
  )
}

const savedImages = ({ page }: { page: Page }) =>
  page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const panels = (await response.json()).head.content.panels as Record<string, { layers: { kind: string; assetId?: string }[] }>
    return Object.entries(panels).flatMap(([panel, { layers }]) => layers.filter((layer) => layer.kind === 'image').map((layer) => `${panel} ${layer.assetId}`))
  }, new URL(page.url()).searchParams.get('cloud')!)

/**
 * With Sewing pattern & pockets open on a saved tee: places the printed
 * patch pocket from Printed 2D and checks it is drawn on the 3D garment, is
 * saved, and one undo takes it off.
 */
export async function expectPrintedPocket({ page, press }: { page: Page; press: 'tap' | 'click' }) {
  const group = page.locator('[data-trim-group="printed-2d"]').getByTestId('printed-graphics')
  await expect(group.getByRole('heading', { name: 'Printed 2D' })).toBeVisible()
  await expect(group.locator('[data-graphic-tile]')).toHaveCount(9)
  const tile = group.getByRole('button', { name: 'Patch Pocket', exact: true })
  await tile.scrollIntoViewIfNeeded()
  const before = await garmentPixels({ page })

  await tile[press]()
  await expect(group.getByRole('status')).toHaveText('Patch Pocket added to the front. Open Graphics to move or resize it.')
  await expect.poll(() => savedImages({ page }), { timeout: 30_000 }).toEqual(['front asset_lib_detail-pocket-patch'])
  // Evidence for the PR, with the pocket still picked.
  if (process.env.PRINTED_2D_EVIDENCE_DIR) {
    await page.screenshot({ path: `${process.env.PRINTED_2D_EVIDENCE_DIR}/after-printed-2d-${page.viewportSize()!.width}.png` })
  }

  // Let go of, so no frame or handles are counted as the pocket.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Rotate handle', exact: true })).toHaveCount(0)
  await expect.poll(async () => changedShare({ page, before, after: await garmentPixels({ page }) }), { timeout: 30_000 }).toBeGreaterThan(0.004)

  await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).first()[press]()
  await expect.poll(async () => changedShare({ page, before, after: await garmentPixels({ page }) }), { timeout: 30_000 }).toBeLessThan(0.001)
  await expectSaved({ page })
  await expect.poll(() => savedImages({ page }), { timeout: 30_000 }).toEqual([])
}
