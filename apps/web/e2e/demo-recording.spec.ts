import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Page, expect, test } from '@playwright/test'

import { chooseTool, drawStroke, expectSaved, focusSide, latestCode, openPanel, panelCanvas, passTermsGate } from './helpers'

/**
 * Recorded fallback for the 1 Dec demo (#201). Plays docs/demo.md's
 * five-minute script against the preview build, slowly enough to watch,
 * and saves the video as `demo-fallback.webm` in the repo root (ignored
 * by git). Runs only on request, after `node scripts/demo-reset.mjs`:
 *
 *   RECORD=1 E2E_BASE_URL=http://localhost:4173 pnpm e2e demo-recording
 */

const EMAIL = 'demo@example.test'
const SIZE = { width: 1440, height: 900 }
const OUTPUT = fileURLToPath(new URL('../demo-fallback.webm', import.meta.url))

test.use({ viewport: SIZE, video: { mode: 'on', size: SIZE } })

/** A pause so a viewer can follow what just happened. */
function beat({ page, ms = 1_200 }: { page: Page; ms?: number }) {
  return page.waitForTimeout(ms)
}

test('demo fallback recording', async ({ page }) => {
  test.skip(!process.env.RECORD || process.env.RECORD === 'landing', 'Set RECORD=1 to record the demo fallback video')
  test.setTimeout(300_000)

  // Sign in with the code from Mailpit.
  await page.goto('/sign-in?returnTo=%2Fstudio')
  await beat({ page })
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).pressSequentially(EMAIL, { delay: 60 })
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email: EMAIL, after: requested })
  await beat({ page })
  await page.getByRole('textbox', { name: '6-digit code' }).pressSequentially(code, { delay: 120 })
  await page.getByRole('button', { name: 'Sign in' }).click()

  // My Studio → the draft.
  await expect(page).toHaveURL(/\/studio$/)
  await passTermsGate({ page })
  await expect(page.getByRole('link', { name: 'Studio draft' })).toBeVisible()
  await beat({ page, ms: 2_500 })
  await page.getByRole('link', { name: 'Studio draft' }).click()
  await expect(panelCanvas({ page, panel: 'Front' })).toBeVisible()
  await expectSaved({ page })
  await beat({ page, ms: 2_500 })

  // Draw on the front, type on the back, mark a sleeve.
  await drawStroke({ page, panel: 'Front' })
  await beat({ page })
  await chooseTool({ page, tool: 'Text' })
  await focusSide({ page, panel: 'Back' })
  await page.getByPlaceholder('Your text').pressSequentially('HELLO', { delay: 100 })
  await page.getByRole('button', { name: 'Tap to place', exact: true }).click()
  const back = await panelCanvas({ page, panel: 'Back' }).boundingBox()
  await page.mouse.click(back!.x + back!.width / 2, back!.y + back!.height / 4)
  await beat({ page })
  await chooseTool({ page, tool: 'Draw' })
  // The tool, not the Brush option group's title (Phase 2), which has the same name.
  await page.getByRole('button', { name: 'Brush', exact: true }).and(page.locator('[aria-pressed]')).click()
  await drawStroke({ page, panel: 'Right sleeve' })
  await expectSaved({ page })
  await beat({ page, ms: 2_500 })

  // A named checkpoint, then restore the seeded "First pass".
  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show' }).click()
  await beat({ page })
  await history.getByRole('button', { name: 'Save checkpoint' }).click()
  await page.getByLabel('Checkpoint name').pressSequentially('Live demo', { delay: 80 })
  await history.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(history.getByRole('listitem').filter({ hasText: 'Live demo' })).toBeVisible()
  await beat({ page, ms: 2_000 })
  const firstPass = history.getByRole('listitem').filter({ hasText: 'First pass' })
  await firstPass.scrollIntoViewIfNeeded()
  await beat({ page })
  await firstPass.getByRole('button', { name: 'Restore', exact: true }).click()
  await beat({ page })
  await history.getByRole('dialog', { name: /^Restore version/ }).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(history.getByRole('listitem').first()).toContainText(/restore/i)
  await expectSaved({ page })
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await beat({ page, ms: 2_500 })

  // Publish the restored version.
  await openPanel({ page, name: 'Publish' })
  await expect(page).toHaveURL(/step=share/)
  await expectSaved({ page })
  await beat({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await beat({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })
  await beat({ page, ms: 2_500 })
  const shareUrl = (await link.getAttribute('href'))!
  const studioUrl = page.url()

  // The public page. One tab keeps the recording in one file; the page is
  // the same signed in or out.
  await page.goto(shareUrl)
  await expect(page.getByRole('heading', { name: 'Studio draft' })).toBeVisible()
  await expect(page.getByRole('img')).toHaveCount(5)
  await beat({ page, ms: 4_000 })

  // Unpublish: the link is gone at once.
  await page.goto(studioUrl)
  await expect(page.getByRole('button', { name: 'Unpublish', exact: true })).toBeVisible()
  await beat({ page })
  await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
  await page.getByRole('button', { name: 'Yes, unpublish' }).click()
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeVisible()
  await beat({ page, ms: 2_000 })
  await page.goto(shareUrl)
  await expect(page.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  await beat({ page, ms: 3_000 })

  await page.close()
  await page.video()!.saveAs(OUTPUT)
})

/**
 * The landing's "How it works" clip (`LandingSteps`): ink and a word put on
 * a flat side, and the 3D garment beside it taking them as they go. Recorded
 * as a guest against a dev server with no sign-in required:
 *
 *   VITE_FLP_REQUIRE_AUTH=false pnpm dev --port 5197
 *   RECORD=landing E2E_BASE_URL=http://localhost:5197 pnpm e2e demo-recording --project chromium
 *
 * It saves `landing-clip.webm` in the repo root (ignored by git), with the
 * crop the page needs in `landing-clip.json`; `node scripts/bake-landing-clip.mjs`
 * then cuts, scales and compresses it into `public/landing/how-it-works.mp4`
 * and its poster `how-it-works.webp` (ffmpeg; no sound track).
 */
test('landing clip: flat to 3D', async ({ page }) => {
  test.skip(process.env.RECORD !== 'landing', 'Set RECORD=landing to record the landing clip')
  test.setTimeout(180_000)
  const CLIP = fileURLToPath(new URL('../landing-clip.webm', import.meta.url))
  const CROP = fileURLToPath(new URL('../landing-clip.json', import.meta.url))
  // The video starts with the page, about now.
  const recording = Date.now()

  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/create?step=design&garment=tee')
  const scene = page.getByRole('img', { name: /^3D preview: / })
  await expect(scene).toBeVisible({ timeout: 30_000 })
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    useEditorStore.getState().setGarmentId({ garmentId: 'tee' })
    useEditorStore.getState().setCameraPreset({ cameraPreset: 'front' })
  })
  await chooseTool({ page, tool: 'Draw' })
  await focusSide({ page, panel: 'Front' })
  await beat({ page, ms: 2_500 })
  const started = Date.now()

  // Two strokes on the flat front, slowly, so the 3D tee is seen taking each.
  const front = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  const at = (x: number, y: number) => [front.x + front.width * x, front.y + front.height * y] as const
  for (const [from, to] of [
    [at(0.36, 0.34), at(0.64, 0.38)],
    [at(0.36, 0.46), at(0.64, 0.5)],
  ]) {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 12 })
    await page.mouse.up()
    await beat({ page, ms: 800 })
  }

  // A word, typed and placed.
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').pressSequentially('MAISON', { delay: 90 })
  await page.getByPlaceholder('Your text').press('Enter')
  await beat({ page, ms: 1_200 })

  // Then turned round in 3D.
  for (const view of ['3/4', 'Back', 'Front']) {
    await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: view, exact: true }).click()
    await beat({ page, ms: 1_400 })
  }

  // The flat side and the 3D view, side by side.
  const left = front
  const right = (await scene.boundingBox())!
  const x = Math.max(0, Math.floor(left.x - 16))
  const y = Math.max(0, Math.floor(Math.min(left.y, right.y) - 16))
  const width = Math.min(SIZE.width - x, Math.ceil(right.x + right.width - x + 16))
  const height = Math.min(SIZE.height - y, Math.ceil(Math.max(left.y + left.height, right.y + right.height) - y + 16))
  writeFileSync(CROP, JSON.stringify({ x, y, width, height, start: (started - recording) / 1000 }))

  await page.close()
  await page.video()!.saveAs(CLIP)
})
