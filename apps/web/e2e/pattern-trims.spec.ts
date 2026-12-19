import { type Page, expect, test } from '@playwright/test'

import { openPatternPieces } from './garment-step'
import { createTee, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * 3D trims (collaborator, 5 Dec, point 4): in the Pattern editor, add a
 * patch pocket and a button to the tee, see them dressed on the 3D drape,
 * and reload to find them saved. WebGL pixels aren't stable enough to
 * compare, so the 3D check reads the counts `PatternTrims` reports from the
 * meshes it built (`pattern-trims-state`).
 */

// Behind a flag the collaborator decides on: these run only against a build
// with `VITE_FLP_TRIMS=true`, which the `all` flag profile (the default,
// playwright.config.ts) sets.
test.skip(process.env.VITE_FLP_TRIMS !== 'true' && (process.env.E2E_FLAGS ?? 'all') !== 'all', 'Trims are off: set VITE_FLP_TRIMS=true or E2E_FLAGS=all')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type SavedTrims = { pockets?: Array<{ id: string; piece: string; x: number; y: number; w: number; h: number; sewn: string[] }>; buttons?: Array<{ id: string; piece: string; x: number; y: number }>; collar?: { height: number } }

async function savedTrims({ page }: { page: Page }): Promise<SavedTrims | null> {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return (await response.json()).head?.content?.pattern?.trims ?? null
  }, designId)
}

const drapeState = (page: Page) => page.getByTestId('pattern-drape-state')

const STAGE = 'canvas[aria-describedby="studio-scene-description"]'

/**
 * The garment's box on the 3D stage, as fractions of the stage: the rows
 * and columns that differ from the backdrop at their row's left edge (the
 * backdrop is a vertical gradient). Adding a pocket on beta (8 Dec) zoomed
 * the stage far out, the tee a fifth of its size, while every count above
 * still read right.
 */
async function garmentOnStage({ page }: { page: Page }) {
  // The camera settles on a new framing over a few of the stage's measures (400 ms apart).
  await page.waitForTimeout(2_000)
  const png = await page.locator(STAGE).screenshot()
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
    const at = (x: number, y: number) => (y * canvas.width + x) * 4
    const box = { left: canvas.width, right: -1, top: canvas.height, bottom: -1 }
    const RIM = 4

    for (let y = RIM; y < canvas.height - RIM; y += 1) {
      const edge = at(RIM, y)

      for (let x = RIM; x < canvas.width - RIM; x += 1) {
        const p = at(x, y)

        if (Math.abs(pixels[p]! - pixels[edge]!) + Math.abs(pixels[p + 1]! - pixels[edge + 1]!) + Math.abs(pixels[p + 2]! - pixels[edge + 2]!) > 24) {
          box.left = Math.min(box.left, x)
          box.right = Math.max(box.right, x)
          box.top = Math.min(box.top, y)
          box.bottom = Math.max(box.bottom, y)
        }
      }
    }

    return { width: (box.right - box.left + 1) / canvas.width, height: (box.bottom - box.top + 1) / canvas.height }
  }, png.toString('base64'))
}

test('add a pocket and a button to the tee, see them in 3D, and reload to find them saved', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'trims' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })

  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectSaved({ page })

  await openPatternPieces({ page })
  const editor = page.getByTestId('pattern-editor')
  await expect(editor).toBeVisible({ timeout: 30_000 })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })

  const trims = page.getByTestId('pattern-trims')
  const state = page.getByTestId('pattern-trims-state')
  await expect(state).toHaveText('No trims yet.')
  const bare = await garmentOnStage({ page })
  expect(bare.height, 'the tee fills the stage before any trim').toBeGreaterThan(0.3)

  // A pocket: it goes on the front's left chest, focused, with its stitch line drawn dashed.
  await trims.getByRole('button', { name: 'Add pocket' }).click()
  const pocket = editor.locator('[data-trim="pocket1"]')
  await expect(pocket).toBeFocused()
  await expect(pocket).toHaveAttribute('aria-label', /^Pocket 1 on Front, 12\.0 by 13\.5 cm, sewn on the right side, bottom and left side/)
  await expect(editor.locator('[data-trim-stitch="pocket1"]')).toHaveAttribute('stroke-dasharray', '6 5')

  // Arrow keys move it, 10 mm with Shift, each its own step.
  await page.keyboard.press('Shift+ArrowUp')
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(state).toHaveAttribute('data-pockets', '1', { timeout: 30_000 })
  expect(Number(await state.getAttribute('data-stitches'))).toBeGreaterThan(20)

  // The stage still frames the tee, not its stitching's shared unit cube at the origin: about the same size.
  const pocketed = await garmentOnStage({ page })
  await test.info().attach('stage before and after the pocket', { body: JSON.stringify({ bare, pocketed }), contentType: 'application/json' })
  expect(pocketed.height / bare.height, 'the tee keeps its size on the stage after a pocket').toBeGreaterThan(0.85)
  expect(pocketed.height / bare.height).toBeLessThan(1.15)
  expect(pocketed.width / bare.width).toBeGreaterThan(0.85)
  expect(pocketed.width / bare.width).toBeLessThan(1.15)

  // A button, placed by clicking a point on the back piece.
  await trims.getByRole('button', { name: 'Add button' }).click()
  await expect(trims.getByRole('button', { name: 'Click the pattern…' })).toHaveAttribute('aria-pressed', 'true')
  const back = editor.locator('[data-piece-fill="back"]')
  const box = (await back.boundingBox())!
  await back.click({ position: { x: box.width / 2, y: box.height / 2 } })
  const button = editor.locator('[data-trim="button1"]')
  await expect(button).toHaveAttribute('aria-label', /^Button 1 on Back, 1\.5 cm across/)
  await expect(page.getByTestId('pattern-trim-tools')).toContainText('Button 1 on Back')

  // Both are dressed on the drape.
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(state).toHaveAttribute('data-buttons', '1', { timeout: 30_000 })
  await expect(state).toHaveText('In 3D: 1 pocket, 1 button.')

  // One that doesn't fit snaps back and says why: a pocket pushed off the side.
  await pocket.focus()

  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press('Shift+ArrowRight')
  }

  await expect(page.getByTestId('pattern-issues')).toContainText('Pocket 1')
  await expectSaved({ page })
  await test.info().attach('pocket and button', { body: await page.screenshot(), contentType: 'image/png' })

  const saved = await savedTrims({ page })
  expect(saved?.pockets).toHaveLength(1)
  expect(saved?.pockets?.[0]).toMatchObject({ id: 'pocket1', piece: 'front', w: 120, h: 135, sewn: ['right', 'bottom', 'left'] })
  expect(saved?.buttons).toHaveLength(1)
  expect(saved?.buttons?.[0]).toMatchObject({ id: 'button1', piece: 'back' })
  const movedTo = saved!.pockets![0]!

  // A reload brings them back, on the sheet and in 3D.
  await page.reload()
  await expectSaved({ page })
  await openPatternPieces({ page })
  await expect(drapeState(page)).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await expect(page.getByTestId('pattern-editor').locator('[data-trim="pocket1"]')).toBeVisible()
  await expect(page.getByTestId('pattern-editor').locator('[data-trim="button1"]')).toBeVisible()
  await expect(page.getByTestId('pattern-trims-state')).toHaveText('In 3D: 1 pocket, 1 button.', { timeout: 30_000 })
  expect((await savedTrims({ page }))?.pockets?.[0]).toEqual(movedTo)

  // Delete removes the focused button.
  await page.getByTestId('pattern-editor').locator('[data-trim="button1"]').focus()
  await page.keyboard.press('Delete')
  await expect(page.getByTestId('pattern-editor').locator('[data-trim="button1"]')).toHaveCount(0)
  await expectSaved({ page })
  expect((await savedTrims({ page }))?.buttons).toBeUndefined()
})
