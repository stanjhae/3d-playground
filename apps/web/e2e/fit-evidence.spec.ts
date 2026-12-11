import { type Page, expect, test } from '@playwright/test'

import { PATTERN_FIGURE_NOTE } from '../src/lib/try-on'

import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * The tee on each figure.
 *
 * - **No arm through the tee** (beta audit, 10 Dec, P0-3: the wearer's right
 *   arm came out through the side of the body panel on five of six figures,
 *   in front of a collapsed sleeve, and the virtual shoot exported it). A
 *   check: each figure, Front and 3/4, is shot twice, worn and in Ghost
 *   (the figure hidden, the cloth as it was), and no skin may be drawn
 *   where the cloth is, out at the sleeves and sides (`skinOnCloth`).
 * - **Try-on fit evidence**, not a check: puts the tee on each figure and
 *   saves a picture to `../../docs/evidence/fit-<figure>-<FIT_EVIDENCE>.png`.
 *   Off unless `FIT_EVIDENCE` is set (`before` or `after`); the fit itself is
 *   checked in `avatars.test.ts`.
 *
 *   FIT_EVIDENCE=after pnpm e2e --project=chromium fit-evidence
 *
 * `FIT_SHOTS=<dir>` also saves the check's pictures, worn and Ghost.
 */

const LABEL = process.env.FIT_EVIDENCE
const SHOTS = process.env.FIT_SHOTS
const FIGURES = [
  { label: 'Tall · Male', file: 'tall-male' },
  { label: 'Tall · Female', file: 'tall-female' },
  { label: 'Standard · Unisex', file: 'house' },
  { label: 'Soft · Female', file: 'soft-female' },
  { label: 'Compact · Male', file: 'compact-male' },
  { label: 'Long line · Female', file: 'long-female' },
  { label: 'Broad · Male', file: 'broad-male' },
]
/** The audit's figures: the evidence pictures predate the other three. */
const EVIDENCE_FIGURES = FIGURES.slice(0, 4)

/**
 * The most skin pixels allowed on the cloth's outer bands, per shot, as a
 * share of the cloth's pixels there. With the house arms in the real tee
 * (the right arm through the body panel) it read 3.0–7.2% on every figure,
 * Front and 3/4; on the tee's own arms, 0.1–0.3% (the arm's edge at a
 * sleeve's hem, where the worn sleeve and the Ghost one differ a little).
 */
const SKIN_ON_CLOTH_MAX = 0.01

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

// Opening the studio compiles the 3D stage: on a busy machine that outlasts `expectSaved`'s wait.
async function expectOpened({ page }: { page: Page }) {
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 90_000 })
}

async function openTeeOnFigures({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectOpened({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectOpened({ page })
}

async function pickFigure({ page, label }: { page: Page; label: string }) {
  const figure = page.getByRole('button', { name: label, exact: true })

  if ((await figure.getAttribute('aria-pressed')) !== 'true') {
    await figure.click()
  }

  await expect(figure).toHaveAttribute('aria-pressed', 'true')
}

/** The stage's middle half (the figure), above the view buttons. */
async function stageClip({ page }: { page: Page }) {
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  return { x: box.x + box.width * 0.25, y: box.y, width: box.width * 0.5, height: box.height - 96 }
}

/** Waits out a camera move and the figure's skin cover (measured once the cloth settles). */
async function settle({ page }: { page: Page }) {
  await page.waitForTimeout(2_000)
  await expect(page.getByRole('status').filter({ hasText: /Loading artwork/ })).toHaveCount(0, { timeout: 20_000 })
}

async function pickView({ page, view }: { page: Page; view: string }) {
  await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: view, exact: true }).click()
}

async function pickMannequin({ page, display }: { page: Page; display: 'Figure' | 'Ghost' }) {
  await page.getByRole('radiogroup', { name: 'Mannequin' }).getByRole('radio', { name: display, exact: true }).click()
}

/**
 * Skin drawn on the cloth: pixels where the Ghost shot has cloth and the
 * worn shot, from the same camera, has skin. Read only out on the sleeves
 * and sides (the outer 30% of the tee's width each way), where an arm goes
 * through: the middle has the neck in the collar's opening, skin by design.
 * At 3/4 only the far side (`sides: 'left'`, the wearer's right): on the
 * near one the arm hangs in front of the back panel, as it should. Skin is
 * warm (red well over blue: the figure's, lit or shaded); the tee is white
 * and the backdrop and base layer grey, all neutral.
 */
function skinOnCloth({ page, worn, ghost, sides }: { page: Page; worn: Buffer; ghost: Buffer; sides: 'both' | 'left' }) {
  return page.evaluate(
    async ([wornData, ghostData, side]) => {
      const pixels = async (data: string) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data }
      }
      const a = await pixels(wornData)
      const b = await pixels(ghostData)
      const { width, height } = a
      const at = (x: number, y: number) => (y * width + x) * 4
      // The floor and its shadows are below the cloth: read the upper part of the stage.
      const bottom = Math.floor(height * 0.7)
      const isCloth = (x: number, y: number) => {
        const p = at(x, y)
        const edge = at(0, y)
        return Math.abs(b.data[p]! - b.data[edge]!) + Math.abs(b.data[p + 1]! - b.data[edge + 1]!) + Math.abs(b.data[p + 2]! - b.data[edge + 2]!) > 24
      }
      let left = width
      let right = -1

      for (let y = 0; y < bottom; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (isCloth(x, y)) {
            left = Math.min(left, x)
            right = Math.max(right, x)
          }
        }
      }

      const band = (right - left) * 0.3
      const read = (x: number) => x <= left + band || (side === 'both' && x >= right - band)
      let cloth = 0
      let skin = 0

      for (let y = 0; y < bottom; y += 1) {
        for (let x = Math.max(left, 0); x <= right; x += 1) {
          if (!read(x) || !isCloth(x, y)) continue
          cloth += 1
          const p = at(x, y)
          const [r, g, bl] = [a.data[p]!, a.data[p + 1]!, a.data[p + 2]!]
          if (r > 90 && r - bl > 22 && r >= g) skin += 1
        }
      }

      return { cloth, skin, share: cloth ? skin / cloth : 0 }
    },
    [worn.toString('base64'), ghost.toString('base64'), sides] as const,
  )
}

/** The share of a shot's pixels that are skin, as `skinOnCloth` reads skin. */
function skinShare({ page, shot }: { page: Page; shot: Buffer }) {
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let skin = 0

    for (let p = 0; p < pixels.length; p += 4) {
      const [r, g, b] = [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!]
      if (r > 90 && r - b > 22 && r >= g) skin += 1
    }

    return skin / (pixels.length / 4)
  }, shot.toString('base64'))
}

test('no arm comes through the tee, on any figure, Front or 3/4', async ({ page }) => {
  test.setTimeout(300_000)
  await openTeeOnFigures({ page, label: 'fit-skin' })
  const found: string[] = []

  for (const figure of FIGURES) {
    await pickFigure({ page, label: figure.label })

    for (const view of ['Front', '3/4']) {
      await pickView({ page, view })
      await settle({ page })
      const clip = await stageClip({ page })
      const name = `${figure.file}-${view === 'Front' ? 'front' : '34'}`
      const worn = await page.screenshot({ clip, ...(SHOTS ? { path: `${SHOTS}/${name}.png` } : {}) })
      await pickMannequin({ page, display: 'Ghost' })
      await settle({ page })
      const ghost = await page.screenshot({ clip, ...(SHOTS ? { path: `${SHOTS}/${name}-ghost.png` } : {}) })
      await pickMannequin({ page, display: 'Figure' })
      const read = await skinOnCloth({ page, worn, ghost, sides: view === 'Front' ? 'both' : 'left' })
      // Cloth was found: the shots are of the tee.
      expect(read.cloth, `${name}: the tee is on the stage`).toBeGreaterThan(2_000)
      found.push(`${name} ${(read.share * 100).toFixed(2)}%`)
      expect.soft(read.share, `${name}: skin drawn on the tee's sleeves and sides`).toBeLessThanOrEqual(SKIN_ON_CLOTH_MAX)
    }
  }

  test.info().annotations.push({ type: 'skin on cloth', description: found.join(', ') })
})

test('a pattern design is shown on its own, and says why', async ({ page }) => {
  // Beta audit, 10 Dec, P0-2: a pattern design's drape is simulated once, on
  // one standard body, so on a figure it stood off boxy, with a torn hem,
  // the same on every figure. Until it is draped per figure, no figure wears it.
  test.setTimeout(240_000)
  const email = newEmail({ label: 'fit-pattern' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectOpened({ page })
  const url = new URL(page.url())
  url.searchParams.set('step', 'select')
  await page.goto(url.toString())
  await expectOpened({ page })
  await page.getByRole('switch', { name: 'Pattern', exact: true }).click()
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 })

  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectOpened({ page })
  await expect(page.getByTestId('avatar-pattern-note')).toHaveText(PATTERN_FIGURE_NOTE)
  await expect(page.getByTestId('virtual-shoot-figure')).toHaveText(PATTERN_FIGURE_NOTE)
  await settle({ page })
  const shot = await page.screenshot({ clip: await stageClip({ page }), ...(SHOTS ? { path: `${SHOTS}/pattern.png` } : {}) })
  // No figure is drawn: no skin anywhere on the stage.
  expect(await skinShare({ page, shot })).toBe(0)
})

test('the tee on each figure (evidence)', async ({ page }) => {
  test.skip(!LABEL, 'evidence only: set FIT_EVIDENCE=before|after')
  test.setTimeout(180_000)
  await openTeeOnFigures({ page, label: 'fit-evidence' })

  for (const figure of EVIDENCE_FIGURES) {
    await pickFigure({ page, label: figure.label })
    await pickView({ page, view: '3/4' })
    await page.waitForTimeout(500)
    await settle({ page })
    await page.screenshot({ clip: await stageClip({ page }), path: `../../docs/evidence/fit-${figure.file}-${LABEL}.png` })
  }
})
